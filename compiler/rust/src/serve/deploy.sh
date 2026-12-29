# Invoked by the optional SSH adapter on Linux. The operator provides a
# dedicated directory and points the static host at its current link.
set -eu
umask 022
fail() { echo "$1" >&2; exit 1; }
cd -P "$1"
[ "$(pwd -P)" = "$1" ] || fail "Use a canonical deployment directory"
exec 9<.
flock -n 9 || fail "Another deployment is active"
store=.netbaui-releases
if [ ! -d "$store" ]; then
  [ "$3" = install ] && [ -z "$(ls -A)" ] || fail "Expected an empty directory"
  mkdir "$store"
  printf '%s\n' netbaui-static-v1 > "$store/format"
fi
[ ! -L "$store" ] && [ "$(cat "$store/format")" = netbaui-static-v1 ] || fail "Unmanaged store"
old=
if [ -L current ]; then
  link=$(readlink current)
  old=$(basename "$(dirname "$link")")
  [ "$link" = "$store/$old/public" ] && [ "$(printf %s "$old" | wc -c)" -eq 64 ] || fail "Unmanaged current link"
  case "$old" in *[!a-f0-9]*) fail "Unexpected current link";; esac
elif [ -e current ]; then
  fail "Refusing to replace an existing file or directory"
fi
tmp=$(mktemp -d "$store/.stage.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
verify() (
  cd -P "$1"
  [ -f sums ] && [ ! -L sums ] && [ -d public ] && [ ! -L public ] || fail "Invalid revision"
  printf '%s  sums\n' "$2" | sha256sum --check --status || fail "Release index differs"
  [ -z "$(find public ! -type d ! -type f -print -quit)" ] || fail "Unexpected file type"
  [ "$(find public -type f -printf x | wc -c)" -eq "$(wc -l <sums)" ] || fail "Unexpected files"
  sha256sum --check --status sums || fail "Release contents differ"
)
dest=$store/$2
if [ "$3" = install ]; then
  mkdir "$tmp/new"
  tar --no-same-owner --no-same-permissions -xf - -C "$tmp/new"
  verify "$tmp/new" "$2"
  if [ ! -e "$dest" ] && [ ! -L "$dest" ]; then
    mv -T "$tmp/new" "$dest"
  fi
fi
[ -d "$dest" ] && [ ! -L "$dest" ] || fail "Unknown release"
verify "$dest" "$2"
ln -s "$dest/public" "$tmp/link"
mv -Tf "$tmp/link" current
printf '%s\n' "$old"
