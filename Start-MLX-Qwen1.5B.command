#!/bin/zsh
# Double-clickable launcher for Qwen 2.5 1.5B (Georgian & Fast)
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
"$DIR/start-mlx-server.sh" qwen1.5b
