// Background music: the official video, in YouTube's own player. It lives outside the
// screens, so it keeps playing as they change. Their rules ask for a visible player.
import { h } from './ui.js';
const VIDEO = 'yXQViqx6GMY'; // Mariah Carey, All I Want For Christmas Is You (Official Video)
let player = null, box = null, volume = 15;
const api = () => new Promise((res, rej) => {
  if (window.YT?.Player) return res();
  window.onYouTubeIframeAPIReady = res;
  document.head.append(h('script', { src: 'https://www.youtube.com/iframe_api', onerror: rej }));
});
export const music = {
  get on() { return !!box; },
  volume(v) { volume = v; player?.setVolume?.(v); },
  async start(onFail) {
    if (box) return;
    const mine = box = h('div', { id: 'music' }, h('div')); document.body.append(box); document.body.dataset.music = 'on';
    const fail = () => { if (box === mine) { this.stop(); onFail?.(); } };
    try { await api(); } catch { return fail(); }
    if (box !== mine) return;
    player = new YT.Player(box.firstChild, { width: '100%', height: '100%', videoId: VIDEO,
      playerVars: { autoplay: 1, loop: 1, playlist: VIDEO, playsinline: 1, rel: 0 },
      events: { onReady: e => { e.target.setVolume(volume); e.target.playVideo(); }, onError: fail } });
  },
  stop() { try { player?.destroy?.(); } catch {} player = null; box?.remove(); box = null; delete document.body.dataset.music; },
};
