#!/bin/zsh
# Double-clickable launcher for Liquid AI LFM 2.5 1.2B (Ultra Fast)
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
"$DIR/start-mlx-server.sh" lfm
