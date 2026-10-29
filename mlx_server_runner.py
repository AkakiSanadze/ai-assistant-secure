#!/usr/bin/env python3
"""
Custom MLX Server Runner optimized for Apple Silicon Macs (especially 8 GB M1/M2/M3).
- Caps Metal GPU buffer cache limit so MLX continuously frees unused buffers back to macOS.
- Prevents BatchGenerator from locking 5.3+ GB of wired (unswappable) physical RAM.
- Executes the official MLX LM HTTP server with full OpenAI-compatible API support.
"""
import sys
import mlx.core as mx

# 1. Aggressively limit MLX GPU cache to 100 MB so freed buffers return immediately to macOS
try:
    mx.set_cache_limit(100 * 1024 * 1024)
except Exception:
    pass

# 2. Prevent BatchGenerator from locking 5.33 GB of physical wired memory on 8 GB Mac
try:
    mx.set_wired_limit = lambda x: 0
except Exception:
    pass

# 3. Run official MLX LM server
from mlx_lm.server import main

if __name__ == "__main__":
    main()
