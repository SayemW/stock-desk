# The whole unit suite in PARTS parts, WIDE at once, each with its own output; prints what failed, and each part's count, so that one without a result shows.
# bash split-checks/suite.sh [parts] [wide]
P=${1:-8}; W=${2:-4}; O=$(mktemp -d)
ls test/*.test.ts | grep -v offline-start > $O/files
one() { NODE_NO_WARNINGS=1 timeout 200 node --import ./test/own-data.ts --test --test-reporter=tap --test-concurrency=2 $(awk -v p=$2 -v k=$1 'NR%p==k' $3/files) > $3/$1.tap 2>&1; }
export -f one
seq 0 $((P-1)) | xargs -P $W -I{} bash -c "one {} $P $O"
for k in $(seq 0 $((P-1))); do echo "part $k: $(grep -E '^# (tests|fail)' $O/$k.tap | tr '\n' ' ')"; grep -E "^not ok|^    [+-] " $O/$k.tap; done
