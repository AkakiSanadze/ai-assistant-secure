#!/bin/zsh
# Double-clickable launcher for Google Gemma 2 2B (Clean Writing & Factuality)
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
"$DIR/start-mlx-server.sh" gemma
