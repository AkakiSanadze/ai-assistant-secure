#!/bin/zsh
# Starts the MLX server for AI Assistant on Apple Silicon Mac.
# Optimized for 8 GB M1: limits Metal GPU buffers and concurrency to prevent OOM/watchdog crashes.
#
# Usage:  ./start-mlx-server.sh instruct   (fast instruct model - no thinking lag)
#         ./start-mlx-server.sh thinking   (reasoning/thinking model)
#         ./start-mlx-server.sh            (default: thinking model)

if [[ "$1" == "instruct" || "$1" == "fast" ]]; then
  MODEL="mlx-community/Qwen3-4B-Instruct-2507-4bit"
elif [[ "$1" == "thinking" ]]; then
  MODEL="mlx-community/Qwen3-4B-Thinking-2507-4bit"
elif [[ -n "$1" ]]; then
  MODEL="$1"
fi

MODEL="${MODEL:-mlx-community/Qwen3-4B-Thinking-2507-4bit}"
PORT="${PORT:-8080}"
URL="http://127.0.0.1:${PORT}"

# Metal memory safety limits for 8 GB Apple Silicon M1
export MLX_MAX_MB_PER_BUFFER=256
export MLX_MAX_OPS_PER_BUFFER=100

# Stop any previous server on this port
lsof -ti tcp:${PORT} | xargs kill 2>/dev/null && sleep 1

echo "▶ Starting MLX server: ${MODEL} on port ${PORT}"
mlx_lm.server \
  --model "${MODEL}" \
  --port "${PORT}" \
  --max-tokens 4096 \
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
