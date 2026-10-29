#!/bin/zsh
# Starts the MLX server for AI Assistant, preloads the model into memory (warm-up),
# and periodically pings it so macOS doesn't page the weights out to swap.
#
# Usage:  ./start-mlx-server.sh instruct   (fast instruct model - no thinking lag)
#         ./start-mlx-server.sh thinking   (reasoning/thinking model)
#         ./start-mlx-server.sh            (default: thinking model)
#         MODEL=mlx-community/... ./start-mlx-server.sh

if [[ "$1" == "instruct" || "$1" == "fast" ]]; then
  MODEL="mlx-community/Qwen3-4B-Instruct-2507-4bit"
elif [[ "$1" == "thinking" ]]; then
  MODEL="mlx-community/Qwen3-4B-Thinking-2507-4bit"
elif [[ -n "$1" ]]; then
  MODEL="$1"
fi

MODEL="${MODEL:-mlx-community/Qwen3-4B-Thinking-2507-4bit}"
PORT="${PORT:-8080}"
KEEP_WARM="${KEEP_WARM:-1}"
KEEP_WARM_INTERVAL="${KEEP_WARM_INTERVAL:-90}"
URL="http://127.0.0.1:${PORT}"

# Stop any previous server on this port
lsof -ti tcp:${PORT} | xargs kill 2>/dev/null && sleep 1

echo "▶ Starting MLX server: ${MODEL} on port ${PORT}"
mlx_lm.server --model "${MODEL}" --port "${PORT}" --max-tokens 4096 --log-level WARNING &
SERVER_PID=$!
trap 'kill ${SERVER_PID} ${WARM_PID} 2>/dev/null; exit 0' INT TERM EXIT

# Wait until the server responds
until curl -s "${URL}/health" >/dev/null; do sleep 0.5; done

ping_model() {
  curl -s "${URL}/v1/chat/completions" -H "Content-Type: application/json" \
    -d "{\"model\":\"${MODEL}\",\"messages\":[{\"role\":\"user\",\"content\":\"hi\"}],\"max_tokens\":1}" >/dev/null
}

echo "▶ Warming up (loading weights into memory)..."
START=$(date +%s)
ping_model
echo "✅ Ready in $(( $(date +%s) - START ))s — ${URL}/v1/chat/completions"

if [[ "${KEEP_WARM}" == "1" ]]; then
  ( while sleep "${KEEP_WARM_INTERVAL}"; do ping_model; done ) &
  WARM_PID=$!
  echo "♨️  Keep-warm ping every ${KEEP_WARM_INTERVAL}s (disable with KEEP_WARM=0)"
fi

wait ${SERVER_PID}
