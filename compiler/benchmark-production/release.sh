#!/bin/sh
# Run in a disposable checkout. Only the CLI source timestamp is touched.
set -eu

# Cargo also invokes the wrapper for probes, dependencies and build scripts.
if [ -n "${NETBAUI_RELEASE_TIMINGS-}" ]; then
    # System tools on macOS clear the search path needed by rust-objcopy.
    lib="${1%/*}/../lib"
    case "${2-}:${3-}" in
        --crate-name:netbaui_rs|--crate-name:netbaui_compiler|--crate-name:netbaui_encoding)
            # Cargo replays cached stderr on a fresh target. Write individual
            # timings outside that stream to count only actual invocations.
            log="$NETBAUI_RELEASE_TIMINGS/$3"
            if [ "$NETBAUI_TIME_OS" = Darwin ]; then
                exec /usr/bin/time -l -o "$log" /usr/bin/env DYLD_LIBRARY_PATH="$lib" "$@"
            fi
            exec /usr/bin/time -f '%e seconds, %M KiB peak RSS' -o "$log" "$@"
            ;;
    esac
    if [ "$NETBAUI_TIME_OS" = Darwin ]; then export DYLD_LIBRARY_PATH="$lib"; fi
    exec "$@"
fi

# RUSTC_WRAPPER keeps the normal crate hashes and stripped binary size.
export RUSTC_WRAPPER="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
export NETBAUI_TIME_OS="$(uname)"
cd "${1:-.}"
for run in 1 2 3; do
    if [ "$run" != 1 ]; then touch compiler/rust/src/main.rs; fi
    echo "Timing Cargo build $run"
    NETBAUI_RELEASE_TIMINGS=$(mktemp -d)
    export NETBAUI_RELEASE_TIMINGS
    set -- cargo +1.100.0 build --release --locked --features project \
        --manifest-path compiler/rust/Cargo.toml --lib --bin netbaui-rs
    if [ "$NETBAUI_TIME_OS" = Darwin ]; then
        /usr/bin/time -l "$@"
    else
        /usr/bin/time -f '%e seconds, %M KiB peak RSS' "$@"
    fi
    for file in "$NETBAUI_RELEASE_TIMINGS"/netbaui_*; do
        [ -f "$file" ] || continue
        echo "Timing rustc for ${file##*/}"
        cat "$file"
        rm "$file"
    done
    rmdir "$NETBAUI_RELEASE_TIMINGS"
    wc -c "${CARGO_TARGET_DIR:-compiler/rust/target}/release/netbaui-rs"
done
