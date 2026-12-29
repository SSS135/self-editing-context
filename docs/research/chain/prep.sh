#!/usr/bin/env bash
# prep.sh <2|3>: waits for the chain's images; build caches; grader check and CRLF round trip in the images the sessions use. The official images follow after the runs (tools/regrade.py, validate.py without "warm").
cd "$(dirname "$0")"; n=$1; until ! grep -vxFf <(docker images --format '{{.Repository}}:{{.Tag}}' | sed 's/.*://') src/ids$n.txt >/dev/null; do sleep 10; done
echo "images of chain$n complete $(date +%T)"; ./go.sh tools/warm.py src/ids$n.txt 2>&1 | tee -a incident/warm-chain$n.txt; ./go.sh validate.py "$(pwd -W)/src/ids$n.txt" warm 2>&1 | tee incident/validate-warm-chain$n.txt | tail -12; ./go.sh tools/roundtrip.py src/ids$n.txt 2>&1 | tee incident/roundtrip-chain$n.txt | tail -14; date
