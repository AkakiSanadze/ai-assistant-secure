#!/bin/zsh
# Double-clickable launcher for Llama 3.2 3B (Smart & Balanced)
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
"$DIR/start-mlx-server.sh" llama3b
