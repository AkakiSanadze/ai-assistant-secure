#!/bin/zsh
# Double-clickable launcher for Qwen3 4B Thinking (Reasoning)
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
"$DIR/start-mlx-server.sh" thinking
