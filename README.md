# hyperexecute-cli-runner

One command to do the whole HyperExecute onboarding flow:

1. **Fetch the sample project** (default: the public [Release Scheduler sample](https://github.com/LambdaTest/hyperexecute-release-scheduler)).
2. **Download the HyperExecute CLI** for your OS (`darwin` / `linux` / `windows`), cached between runs.
3. **Run it** with your `hyperexecute.yaml` and credentials.

## Usage

```sh
# with env credentials (recommended)
export LT_USERNAME="your-username"
export LT_ACCESS_KEY="your-access-key"
npx @lambdatest/hyperexecute-cli-runner

# or pass them as flags
npx @lambdatest/hyperexecute-cli-runner --user "$LT_USERNAME" --key "$LT_ACCESS_KEY" --config hyperexecute.yaml
```

That expands to the standard CLI call the HyperExecute docs show:

```sh
./hyperexecute --user <user> --key <key> --config <your_yaml_file>
```

## Options

| Option | Description | Default |
| --- | --- | --- |
| `--user <user>` | LambdaTest username | `LT_USERNAME` env |
| `--key <key>` | LambdaTest access key | `LT_ACCESS_KEY` env |
| `--config <file>` | HyperExecute YAML to run | `hyperexecute.yaml` |
| `--sample <git-url>` | Sample project to clone | Release Scheduler sample |
| `--dir <path>` | Directory to clone the sample into | repo name |
| `--os <linux\|mac\|win>` | Override OS detection | auto |
| `--no-sample` | Don't clone; run in the current directory | off |
| `--download-only` | Download the CLI and print its path, don't run | off |
| `-h, --help` / `-v, --version` | Help / version | |

### Common flows

```sh
# Already inside a HyperExecute project (has hyperexecute.yaml):
npx @lambdatest/hyperexecute-cli-runner --no-sample

# Use a different sample / your own repo:
npx @lambdatest/hyperexecute-cli-runner --sample https://github.com/LambdaTest/junit-selenium-hyperexecute-sample.git

# Just grab the CLI binary for Linux:
npx @lambdatest/hyperexecute-cli-runner --download-only --os linux
```

## Credentials & security

- Credentials come **only** from `--user`/`--key` or `LT_USERNAME`/`LT_ACCESS_KEY`. Nothing is hardcoded.
- The access key is **masked** in all console output.
- Prefer the environment variables over flags so the key doesn't land in shell history or process listings.
- Get your username/key from **LambdaTest → Account → Password & Security**.

## Requirements

- **Node.js ≥ 16** (for `npx`).
- **git** (only when cloning a sample; not needed with `--no-sample`).
- The sample project you run determines any further toolchain (e.g. the Release Scheduler sample needs Python 3; a JUnit/Selenium sample needs Java + Maven).

## How it works

- CLI binaries are fetched from `https://downloads.lambdatest.com/hyperexecute/<os>/hyperexecute[.exe]` and cached under `~/.cache/hyperexecute-cli-runner/<os>/` (or `%LOCALAPPDATA%` on Windows).
- The runner is dependency-free (Node built-ins only) and exits with the HyperExecute CLI's own exit code.

## Publishing (maintainers)

For `npx @lambdatest/hyperexecute-cli-runner` to resolve for end users, publish this package to the npm registry (`npm publish`). The source lives in a private repo; decide the npm visibility/scope and `license` field at publish time.
