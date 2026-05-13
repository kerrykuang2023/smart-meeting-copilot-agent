# Docker 全栈（infra/docker-compose.yml + docker-compose.stack.yml）
# 用法（仓库根目录）：
#   .\scripts\docker-stack.ps1 up -d --build
#   .\scripts\docker-stack.ps1 ps -a
#   .\scripts\docker-stack.ps1 logs api --tail 80
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root
& docker compose `
  -f infra/docker-compose.yml `
  -f infra/docker-compose.stack.yml `
  @args
