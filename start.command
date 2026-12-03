#!/bin/zsh -l
cd -- "${0:A:h}" || exit 1
export PYTHONUTF8=1
exec python3 -m studio dev
