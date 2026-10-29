#!/bin/zsh
# Double-clickable launcher for Qwen3 4B Instruct (Fast)
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
"$DIR/start-mlx-server.sh" instruct
