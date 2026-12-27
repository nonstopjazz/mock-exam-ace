cd $1; ls t*.jpg | sort -V | sed "s/^/file '/;s/$/'/" > l.txt; ffmpeg -v error -y -r 1 -f concat -safe 0 -i l.txt -vf "scale=800:-1,tile=3x${2:-7}" -frames:v 1 ../$1.jpg
