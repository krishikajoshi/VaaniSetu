// Require two complete MPEG Layer III frames. The browser still confirms duration before showing controls.
export function hasMp3Frames(data: Uint8Array) {
  let start = 0;
  if (data[0] === 73 && data[1] === 68 && data[2] === 51 && data.length >= 10) {
    start = 10 + (data[6] << 21 | data[7] << 14 | data[8] << 7 | data[9]);
    if (data[5] & 16) start += 10;
  }
  for (let frame = 0; frame < 2; frame++) {
    if (start + 4 >= data.length || data[start] !== 255 || (data[start + 1] & 230) !== 226) return false;
    const version = (data[start + 1] >> 3) & 3;
    if (version === 1) return false;
    const bitrate = (version === 3 ? [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320] :
      [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[data[start+2] >> 4];
    const rate = [44100,48000,32000][(data[start+2] >> 2) & 3] / (version === 3 ? 1 : version === 2 ? 2 : 4);
    if (!bitrate || !rate) return false;
    start += Math.floor((version === 3 ? 144000 : 72000) * bitrate / rate) + ((data[start+2] >> 1) & 1);
    if (start > data.length) return false;
  }
  return true;
}
