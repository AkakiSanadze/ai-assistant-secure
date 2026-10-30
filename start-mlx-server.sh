#!/bin/zsh
# Starts the MLX server for AI Assistant on Apple Silicon Mac.
# Optimized for 8 GB M1: limits Metal GPU buffer cache to prevent OOM/watchdog crashes.
#
# Usage:  ./start-mlx-server.sh gemma       (Google Gemma 2 2B - clean writing ~45 t/s, 1.5 GB)
#         ./start-mlx-server.sh lfm        (LFM 2.5 1.2B - ultra fast ~62 t/s, 660 MB)
#         ./start-mlx-server.sh qwen1.5b   (Qwen 2.5 1.5B - Georgian & fast ~55 t/s)
#         ./start-mlx-server.sh llama3b    (Llama 3.2 3B - smart & balanced ~32 t/s)
#         ./start-mlx-server.sh instruct   (Qwen3 4B Instruct - fast 4B model)
#         ./start-mlx-server.sh thinking   (Qwen3 4B Thinking - reasoning model)

DIR="$(cd "$(dirname "$0")" && pwd)"

if [[ "$1" == "gemma" || "$1" == "gemma2" || "$1" == "gemma-2-2b" || "$1" == "gemma2b" ]]; then
  MODEL="mlx-community/gemma-2-2b-it-4bit"
elif [[ "$1" == "lfm" || "$1" == "lfm1.2b" || "$1" == "lfm2.5" || "$1" == "ultra-fast" ]]; then
  MODEL="mlx-community/LFM2.5-1.2B-Instruct-4bit"
elif [[ "$1" == "qwen1.5" || "$1" == "qwen1.5b" || "$1" == "georgian" ]]; then
  MODEL="mlx-community/Qwen2.5-1.5B-Instruct-4bit"
elif [[ "$1" == "llama" || "$1" == "llama3" || "$1" == "llama3.2" || "$1" == "llama3b" ]]; then
  MODEL="mlx-community/Llama-3.2-3B-Instruct-4bit"
elif [[ "$1" == "instruct" || "$1" == "fast" || "$1" == "qwen4b-instruct" ]]; then
  MODEL="mlx-community/Qwen3-4B-Instruct-2507-4bit"
elif [[ "$1" == "thinking" || "$1" == "qwen4b-thinking" ]]; then
  MODEL="mlx-community/Qwen3-4B-Thinking-2507-4bit"
elif [[ -n "$1" ]]; then
  MODEL="$1"
fi

MODEL="${MODEL:-mlx-community/Qwen3-4B-Thinking-2507-4bit}"
PORT="${PORT:-8080}"
URL="http://127.0.0.1:${PORT}"

# Stop any previous server on this port
lsof -ti tcp:${PORT} | xargs kill 2>/dev/null && sleep 1

echo "▶ Starting MLX server: ${MODEL} on port ${PORT}"

# Run via memory-safe MLX runner (prevents OOM on 8 GB M1 Macs)
python3 "${DIR}/mlx_server_runner.py" \
  --model "${MODEL}" \
  --port "${PORT}" \
  --max-tokens 2048 \
  --prompt-concurrency 1 \
  --decode-concurrency 1 \
  --log-level WARNING &

SERVER_PID=$!
trap 'kill ${SERVER_PID} 2>/dev/null; exit 0' INT TERM EXIT

# Wait until the server responds
until curl -s "${URL}/health" >/dev/null; do sleep 0.5; done

echo "▶ Warming up (loading weights into unified memory)..."
START=$(date +%s)
curl -s "${URL}/v1/chat/completions" -H "Content-Type: application/json" \
  -d "{\"model\":\"${MODEL}\",\"messages\":[{\"role\":\"user\",\"content\":\"hi\"}],\"max_tokens\":1}" >/dev/null

echo "✅ Ready in $(( $(date +%s) - START ))s — ${URL}/v1/chat/completions"
echo "💡 Server is active. Leave this window open or press Ctrl+C to stop."

wait ${SERVER_PID}
