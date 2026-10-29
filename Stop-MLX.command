#!/bin/zsh
# Double-clickable script to stop running MLX server
echo "Stopping MLX Server on port 8080..."
if lsof -ti tcp:8080 | xargs kill 2>/dev/null; then
    echo "✅ MLX Server has been stopped successfully."
else
    echo "ℹ️ No MLX server was running on port 8080."
fi
sleep 2
