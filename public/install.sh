#!/bin/sh
# The Autop runner installer: https://autop.dev/install.sh
#
#   curl -fsSL https://autop.dev/install.sh | sh
#
# It does exactly two things — check that this machine is plausible, and put
# the `autop` command on it — then hands over to `autop runner setup`, which
# asks the questions and writes the files (design: D67). Nothing here knows
# about versions, ports, config shape or Docker: that all lives in the wizard,
# where it is tested.
#
# Read it before running it if you prefer:
#   curl -fsSL https://autop.dev/install.sh -o install.sh && less install.sh && sh install.sh
set -eu

API_URL="${AUTOP_URL:-https://api.autop.dev}"
# A local wheel or sdist path works here too, which is how the installer is
# exercised before a release is published.
PACKAGE="${AUTOP_INSTALL_PACKAGE:-autop-runner}"

say() { printf '%s\n' "$*"; }
die() { printf 'install: %s\n' "$*" >&2; exit 3; }
have() { command -v "$1" >/dev/null 2>&1; }

uid="${AUTOP_INSTALL_FAKE_UID:-$(id -u)}"
if [ "$uid" = "0" ]; then
  die "do not install as root: the runner runs as the user that owns your clones"
fi

system=$(uname -s)
machine=$(uname -m)
case "$system" in
  Darwin | Linux) ;;
  *) die "$system is not supported; Autop runners run on macOS and Linux" ;;
esac
case "$machine" in
  arm64 | aarch64 | x86_64 | amd64) ;;
  *) die "$machine is not supported; Autop runners need arm64 or x86_64" ;;
esac
have curl || die "curl is required"
if ! have docker; then
  say "note: Docker was not found. The container install is the default;"
  say "      the wizard will explain your options in a moment."
fi

if have uv; then
  say "Installing the autop command with uv…"
  uv tool install --quiet --force "$PACKAGE"
elif have pipx; then
  say "Installing the autop command with pipx…"
  pipx install --force "$PACKAGE"
else
  python=""
  for candidate in python3.13 python3; do
    have "$candidate" || continue
    if "$candidate" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 13) else 1)'; then
      python="$candidate"
      break
    fi
  done
  [ -n "$python" ] || die "uv, pipx, or Python 3.13+ is required to install autop"
  say "Installing the autop command into $HOME/.autop/venv…"
  "$python" -m venv "$HOME/.autop/venv"
  "$HOME/.autop/venv/bin/pip" install --quiet --upgrade "$PACKAGE"
  mkdir -p "$HOME/.local/bin"
  ln -sf "$HOME/.autop/venv/bin/autop" "$HOME/.local/bin/autop"
fi

autop=$(command -v autop 2>/dev/null || true)
[ -n "$autop" ] || autop="$HOME/.local/bin/autop"
[ -x "$autop" ] || die "the autop command was not installed; see https://autop.dev/docs"

# uv and pipx can each install `autop` somewhere that isn't on PATH without
# saying so themselves (uv's own warning is silenced by --quiet); check the
# directory we are actually about to exec from, regardless of which installer
# ran, so a successful install never leaves the customer unable to type `autop`.
autop_dir=$(dirname "$autop")
case ":$PATH:" in
  *":$autop_dir:"*) ;;
  *)
    say "note: $autop_dir is not on your PATH; add it to use \`autop\` later"
    say "      e.g. add this to your shell profile: export PATH=\"$autop_dir:\$PATH\""
    if have uv; then
      say "      or run: uv tool update-shell"
    fi
    ;;
esac

if [ "${AUTOP_INSTALL_DRY_RUN:-}" = "1" ]; then
  say "would exec: $autop runner setup --url $API_URL $*"
  exit 0
fi

exec "$autop" runner setup --url "$API_URL" "$@"
