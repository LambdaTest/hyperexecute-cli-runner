#!/usr/bin/env node
'use strict';

/*
 * hyperexecute-cli-runner
 * Full HyperExecute onboarding in one command:
 *   1. clone a sample project (default: the public Release Scheduler sample),
 *   2. download the HyperExecute CLI for the detected OS,
 *   3. run it with your YAML + credentials.
 *
 * Credentials are read from --user/--key or LT_USERNAME/LT_ACCESS_KEY only.
 * Nothing is ever hardcoded, and the access key is masked in all output.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const VERSION = require('../package.json').version;
const DEFAULT_SAMPLE = 'https://github.com/LambdaTest/hyperexecute-release-scheduler.git';
const DEFAULT_CONFIG = 'hyperexecute.yaml';
const CLI_BASE = 'https://downloads.lambdatest.com/hyperexecute';

function die(msg, code) {
  console.error('Error: ' + msg);
  process.exit(code == null ? 2 : code);
}

// Show only a hint of the key, never the whole value.
function mask(s) {
  if (!s) return '';
  return s.length <= 6 ? '***' : s.slice(0, 3) + '…' + s.slice(-2);
}

const HELP = `hyperexecute-cli-runner v${VERSION}

Fetch a HyperExecute sample, download the HyperExecute CLI for your OS, and run it.

Usage:
  npx @lambdatest/hyperexecute-cli-runner [options]

Options:
  --user <user>          LambdaTest username   (or env LT_USERNAME)
  --key <key>            LambdaTest access key (or env LT_ACCESS_KEY)
  --config <file>        HyperExecute YAML to run      (default: ${DEFAULT_CONFIG})
  --sample <git-url>     Sample project to clone       (default: ${DEFAULT_SAMPLE})
  --dir <path>           Directory to clone the sample into (default: repo name)
  --os <linux|mac|win>   Override OS detection
  --no-sample            Do not clone; run in the current directory
  --download-only        Download the CLI and print its path, do not run
  --refresh              Re-download the CLI even if a cached copy exists
  --sha256 <hex>         Verify the downloaded CLI against this SHA-256 checksum
  -h, --help             Show this help
  -v, --version          Show version

Examples:
  LT_USERNAME=you LT_ACCESS_KEY=xxxx npx @lambdatest/hyperexecute-cli-runner
  npx @lambdatest/hyperexecute-cli-runner --user you --key xxxx --config hyperexecute.yaml
  npx @lambdatest/hyperexecute-cli-runner --no-sample        # inside an existing project
  npx @lambdatest/hyperexecute-cli-runner --download-only --os linux --refresh
`;

function parseArgs(argv) {
  const o = { config: DEFAULT_CONFIG, sample: DEFAULT_SAMPLE, noSample: false, downloadOnly: false, refresh: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) die('Missing value for ' + a);
      return v;
    };
    switch (a) {
      case '--user': o.user = next(); break;
      case '--key': o.key = next(); break;
      case '--config': o.config = next(); break;
      case '--sample': o.sample = next(); break;
      case '--dir': o.dir = next(); break;
      case '--os': o.os = next(); break;
      case '--no-sample': o.noSample = true; break;
      case '--download-only': o.downloadOnly = true; break;
      case '--refresh': o.refresh = true; break;
      case '--sha256': o.sha256 = next().toLowerCase(); break;
      case '-h': case '--help': o.help = true; break;
      case '-v': case '--version': o.version = true; break;
      default: die('Unknown argument: ' + a);
    }
  }
  return o;
}

function platformSlug(override) {
  const m = (override || '').toLowerCase();
  if (m === 'mac' || m === 'macos' || m === 'darwin') return 'darwin';
  if (m === 'win' || m === 'windows') return 'windows';
  if (m === 'linux') return 'linux';
  if (override) die('Unknown --os: ' + override + ' (use linux|mac|win)');
  switch (process.platform) {
    case 'darwin': return 'darwin';
    case 'win32': return 'windows';
    case 'linux': return 'linux';
    default: return die('Unsupported OS: ' + process.platform + '. Use --os linux|mac|win.');
  }
}

function download(url, dest, redirects) {
  redirects = redirects || 0;
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Too many redirects'));
    const req = https.get(url, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
        res.resume();
        const loc = res.headers.location;
        if (!loc) return reject(new Error('Redirect without Location header'));
        return resolve(download(new URL(loc, url).toString(), dest, redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('HTTP ' + res.statusCode + ' for ' + url));
      }
      const tmp = dest + '.download';
      const file = fs.createWriteStream(tmp);
      res.pipe(file);
      file.on('finish', () => file.close(() => {
        try { fs.renameSync(tmp, dest); resolve(); } catch (e) { reject(e); }
      }));
      file.on('error', (e) => { try { fs.unlinkSync(tmp); } catch (_) {} reject(e); });
    });
    req.on('error', reject);
  });
}

function cacheDir(slug) {
  const base = process.env.XDG_CACHE_HOME
    || (process.platform === 'win32' ? (process.env.LOCALAPPDATA || os.tmpdir()) : path.join(os.homedir(), '.cache'));
  const d = path.join(base, 'hyperexecute-cli-runner', slug);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function sha256File(file) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}

async function ensureCli(slug, opts) {
  opts = opts || {};
  const exe = slug === 'windows' ? 'hyperexecute.exe' : 'hyperexecute';
  const dest = path.join(cacheDir(slug), exe);
  const cached = fs.existsSync(dest);

  // Reuse the cache unless --refresh was passed. Note: the HyperExecute CLI is a
  // moving target; use --refresh to pick up a newer build.
  if (cached && !opts.refresh) {
    if (opts.sha256 && sha256File(dest) !== opts.sha256) {
      die('Cached CLI SHA-256 does not match --sha256 (' + dest + '). Re-run with --refresh.');
    }
    return dest;
  }

  const url = CLI_BASE + '/' + slug + '/' + exe;
  process.stderr.write('Downloading HyperExecute CLI (' + slug + (opts.refresh && cached ? ', refresh' : '') + ')…\n');
  await download(url, dest);

  if (opts.sha256) {
    const got = sha256File(dest);
    if (got !== opts.sha256) {
      try { fs.unlinkSync(dest); } catch (_) {}
      die('Downloaded CLI SHA-256 mismatch.\n  expected ' + opts.sha256 + '\n  got      ' + got);
    }
    process.stderr.write('Checksum OK (sha256)\n');
  }

  if (slug !== 'windows') { try { fs.chmodSync(dest, 0o700); } catch (_) {} }
  return dest;
}

function haveGit() {
  return spawnSync('git', ['--version'], { stdio: 'ignore' }).status === 0;
}

function cloneSample(sample, dir) {
  const target = dir || path.basename(sample.replace(/\.git$/, '')) || 'hyperexecute-sample';
  if (fs.existsSync(target)) {
    process.stderr.write('Directory "' + target + '" already exists; using it (skipping clone).\n');
    return target;
  }
  if (!haveGit()) die('git is required to fetch the sample project. Install git, or use --no-sample.');
  process.stderr.write('Cloning sample: ' + sample + '\n');
  const r = spawnSync('git', ['clone', '--depth', '1', sample, target], { stdio: 'inherit' });
  if (r.status !== 0) {
    die('git clone failed. For a private sample ensure your git auth has access, or pass --sample <url> / --no-sample.', r.status || 2);
  }
  return target;
}

(async () => {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) { process.stdout.write(HELP); return; }
  if (o.version) { process.stdout.write(VERSION + '\n'); return; }

  const user = o.user || process.env.LT_USERNAME;
  const key = o.key || process.env.LT_ACCESS_KEY;
  const slug = platformSlug(o.os);

  // 1. Sample project. Skip the clone if we are already in a project that has
  //    the config (unless an explicit --dir was requested).
  let projectDir = process.cwd();
  if (!o.noSample) {
    const hasConfigHere = fs.existsSync(path.join(process.cwd(), o.config));
    if (hasConfigHere && !o.dir) {
      process.stderr.write('Found ' + o.config + ' in the current directory; skipping sample clone (use --sample/--dir to force).\n');
    } else {
      projectDir = path.resolve(cloneSample(o.sample, o.dir));
    }
  }

  // 2. HyperExecute CLI for this OS.
  const cli = await ensureCli(slug, { refresh: o.refresh, sha256: o.sha256 });
  if (o.downloadOnly) { process.stdout.write(cli + '\n'); return; }

  // 3. Run. Credentials are required only to actually run a Job.
  if (!user) die('Missing credentials: pass --user or set LT_USERNAME.');
  if (!key) die('Missing credentials: pass --key or set LT_ACCESS_KEY.');

  const configPath = path.isAbsolute(o.config) ? o.config : path.join(projectDir, o.config);
  if (!fs.existsSync(configPath)) {
    die('Config not found: ' + configPath + '. Pass --config <file>, or run inside a project that has it.');
  }

  process.stderr.write('Running HyperExecute CLI  user=' + user + '  key=' + mask(key) + '  config=' + path.basename(configPath) + '\n');
  // The HyperExecute CLI takes the key as a flag (same as LambdaTest's official
  // run script), so it is visible to `ps` for the duration of the Job. We also
  // pass it in the child's env for CLI versions that prefer that. Prefer running
  // on a trusted host and rotating keys.
  const r = spawnSync(cli, ['--user', user, '--key', key, '--config', configPath], {
    stdio: 'inherit',
    cwd: projectDir,
    env: Object.assign({}, process.env, { LT_USERNAME: user, LT_ACCESS_KEY: key }),
  });
  if (r.error) die(r.error.message, 2);
  process.exit(r.status == null ? 2 : r.status);
})().catch((e) => die(e && e.message ? e.message : String(e)));
