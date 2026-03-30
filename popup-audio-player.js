/* popup-audio-player.js */

class AudioPlayerPopup {
    constructor() {
        this.playlist = [];
        this.currentTrack = 0;
        this.audio = new Audio();
        this.totalDuration = 0;
        this.overlay = null;
        this.playbackSpeed = 1.0;
    }

    createPopup() {
        this.overlay = document.createElement('div');
        this.overlay.className = 'audio-player-popup-overlay';

        const popup = document.createElement('div');
        popup.className = 'audio-player-popup';

        popup.innerHTML = `
            <div class="header">
                <h3>Audio Player</h3>
                <div>
                    <button class="download-btn icon-btn kc-icon-btn" title="Download audio">
                        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="7 10 12 15 17 10"></polyline>
                            <line x1="12" y1="15" x2="12" y2="3"></line>
                        </svg>
                    </button>
                    <button class="close-btn">&times;</button>
                </div>
            </div>
            <div class="controls">
                <button class="skip-backward-btn icon-btn kc-icon-btn" title="Skip backward 15 seconds">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M11 17l-5-5 5-5v10z"></path>
                        <path d="M18 17l-5-5 5-5v10z"></path>
                    </svg>
                </button>
                <button class="play-pause-btn icon-btn kc-icon-btn" title="Play">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polygon points="5 3 19 12 5 21 5 3"></polygon>
                    </svg>
                </button>
                <button class="skip-forward-btn icon-btn kc-icon-btn" title="Skip forward 15 seconds">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M13 17l5-5-5-5v10z"></path>
                        <path d="M6 17l5-5-5-5v10z"></path>
                    </svg>
                </button>
            </div>
            <div class="progress-bar">
                <div class="progress"></div>
            </div>
            <div class="time-display">0:00 / 0:00</div>
            <div class="speed-control">
                <button class="speed-down-btn icon-btn kc-icon-btn" title="Decrease speed">-</button>
                <span class="speed-display">1.00x</span>
                <button class="speed-up-btn icon-btn kc-icon-btn" title="Increase speed">+</button>
            </div>
        `;

        this.overlay.appendChild(popup);
        document.body.appendChild(this.overlay);

        this.playPauseBtn = popup.querySelector('.play-pause-btn');
        this.skipBackwardBtn = popup.querySelector('.skip-backward-btn');
        this.skipForwardBtn = popup.querySelector('.skip-forward-btn');
        this.progressBar = popup.querySelector('.progress-bar');
        this.progress = popup.querySelector('.progress');
        this.timeDisplay = popup.querySelector('.time-display');
        this.speedDownBtn = popup.querySelector('.speed-down-btn');
        this.speedDisplay = popup.querySelector('.speed-display');
        this.speedUpBtn = popup.querySelector('.speed-up-btn');
        this.closeBtn = popup.querySelector('.close-btn');
        this.downloadBtn = popup.querySelector('.download-btn');

        this.loadSpeed();
        this.addEventListeners();
    }

    addEventListeners() {
        this.playPauseBtn.addEventListener('click', () => this.togglePlayPause());
        this.skipBackwardBtn.addEventListener('click', () => this.skip(-15));
        this.skipForwardBtn.addEventListener('click', () => this.skip(15));
        this.speedDownBtn.addEventListener('click', () => this.changeSpeed(-0.25));
        this.speedUpBtn.addEventListener('click', () => this.changeSpeed(0.25));
        this.closeBtn.addEventListener('click', () => this.hide());
        this.progressBar.addEventListener('click', (e) => this.seek(e));
        this.downloadBtn.addEventListener('click', () => this.download());
    }

    togglePlayPause() {
        if (this.audio.paused) {
            this.play();
        } else {
            this.pause();
        }
    }

    play() {
        if (this.playlist.length === 0) return;
        this.audio.play();
        this.playPauseBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>`;
        this.playPauseBtn.title = 'Pause';
        this.updateProgress();
    }

    pause() {
        this.audio.pause();
        this.playPauseBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>`;
        this.playPauseBtn.title = 'Play';
    }

    skip(seconds) {
        this.audio.currentTime += seconds;
    }

    changeSpeed(delta) {
        let newSpeed = this.playbackSpeed + delta;
        if (newSpeed >= 0.25 && newSpeed <= 3.0) {
            this.setSpeed(newSpeed);
        }
    }

    setSpeed(speed) {
        this.playbackSpeed = speed;
        this.audio.playbackRate = this.playbackSpeed;
        this.speedDisplay.textContent = `${this.playbackSpeed.toFixed(2)}x`;
        chrome.storage.local.set({ 'tts-speed': this.playbackSpeed });
    }

    async loadSpeed() {
        const result = await chrome.storage.local.get('tts-speed');
        const speed = result['tts-speed'] || 1.0;
        this.setSpeed(speed);
    }

    seek(e) {
        const progressBarRect = this.progressBar.getBoundingClientRect();
        const seekPosition = (e.clientX - progressBarRect.left) / progressBarRect.width;
        this.audio.currentTime = this.audio.duration * seekPosition;
    }

    updateProgress() {
        const update = () => {
            if (this.audio.duration) {
                const progressPercentage = (this.audio.currentTime / this.audio.duration) * 100;
                this.progress.style.width = `${progressPercentage}%`;
            }

            let totalPlayedTime = 0;
            for (let i = 0; i < this.currentTrack; i++) {
                totalPlayedTime += this.playlist[i].duration || 0;
            }
            totalPlayedTime += this.audio.currentTime;

            this.updateTimeDisplay(totalPlayedTime);

            if (this.isPlaying() && this.overlay && this.overlay.style.display !== 'none') {
                requestAnimationFrame(update);
            }
        };
        requestAnimationFrame(update);
    }

    updateTimeDisplay(currentTime) {
        const formattedCurrentTime = this.formatTime(currentTime || 0);
        const totalTime = this.formatTime(this.getTotalDuration());
        this.timeDisplay.textContent = `${formattedCurrentTime} / ${totalTime}`;
    }

    formatTime(seconds) {
        const minutes = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60).toString().padStart(2, '0');
        return `${minutes}:${secs}`;
    }

    load(playlist, autoplay = false) {
        if (!this.overlay) {
            this.createPopup();
        }

        const loadPromises = playlist.map(src => {
            return new Promise((resolve) => {
                const audio = new Audio(src);
                audio.addEventListener('loadedmetadata', () => {
                    this.totalDuration += audio.duration;
                    resolve(audio);
                });
            });
        });

        Promise.all(loadPromises).then(loadedAudios => {
            this.playlist = loadedAudios;
            this.currentTrack = 0;
            this.loadTrack(this.currentTrack);
            this.updateTimeDisplay();
            this.show();
            if (autoplay) {
                this.play();
            }
        });
    }

    loadTrack(index) {
        if (index >= 0 && index < this.playlist.length) {
            this.audio = this.playlist[index];
            this.audio.playbackRate = this.playbackSpeed;
            this.audio.addEventListener('ended', () => this.playNext());
        }
    }

    playNext() {
        this.currentTrack++;
        if (this.currentTrack < this.playlist.length) {
            this.loadTrack(this.currentTrack);
            this.play();
        } else {
            this.hide();
        }
    }

    getTotalDuration() {
        return this.totalDuration;
    }

    show() {
        if (!this.overlay) {
            this.createPopup();
        }
        this.overlay.style.display = 'flex';
    }

    hide() {
        this.pause();
        this.playlist.forEach(audio => URL.revokeObjectURL(audio.src));
        this.playlist = [];
        this.currentTrack = 0;
        this.totalDuration = 0;
        if (this.overlay) {
            this.overlay.remove();
            this.overlay = null;
        }
    }

    isPlaying() {
        return !this.audio.paused;
    }

    async download() {
        const blobs = await Promise.all(this.playlist.map(async (audio) => {
            const response = await fetch(audio.src);
            return response.blob();
        }));

        const combinedBlob = new Blob(blobs, { type: 'audio/mpeg' });
        const url = URL.createObjectURL(combinedBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'audio.mp3';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
}