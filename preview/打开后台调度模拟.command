#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
exec ./打开前后端联调.command --simulate-notifications
