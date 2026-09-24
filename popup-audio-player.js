/* ==========================================================================
   SOTA TTS Audio Player Suite
   State-of-the-Art non-blocking audio suite with Floating Dock, Mini Dynamic Island,
   Expanded Studio Drawer, Unified Multi-Chunk Timeline, Live Waveform & Chat Sync.
   ========================================================================== */

class AudioPlayerPopup {
    constructor() {
        // Return existing singleton if one exists
        if (window.sotaAudioPlayerInstance) {
            return window.sotaAudioPlayerInstance;
        }

        this.playlist = [];
        this.chunkUrls = [];
        this.chunkDurations = [];
        this.chunkStarts = [];
        this.totalDuration = 0;
        this.currentTrack = 0;
        this.audio = null;
        this.playbackSpeed = 1.0;
        this.volume = 1.0;
        this.isMuted = false;
        this.displayMode = 'docked'; // 'docked' | 'mini' | 'expanded'
        this.metadata = {
            text: '',
            chunks: [],
            voice: 'af_sky',
            modelLabel: 'TTS',
            sourceButton: null,
            messageElement: null
        };

        this.transcriptSentences = [];
        this.currentActiveSentenceIndex = -1;
        this.currentActiveWordIndex = -1;

        this.container = null;
        this.isDragging = false;
        this.animationFrameId = null;
        this.visualizerId = null;

        // Web Audio visualizer nodes
        this.audioCtx = null;
        this.analyser = null;
        this.audioSourceNode = null;

        this.boundKeyDown = this.handleKeyDown.bind(this);
        this.boundMouseMove = this.handleScrubMove.bind(this);
        this.boundMouseUp = this.handleScrubEnd.bind(this);

        this.loadSettings();

        window.sotaAudioPlayerInstance = this;
    }

    static getInstance() {
        if (!window.sotaAudioPlayerInstance) {
            window.sotaAudioPlayerInstance = new AudioPlayerPopup();
        }
        return window.sotaAudioPlayerInstance;
    }

    async loadSettings() {
        try {
            const data = await chrome.storage.local.get(['tts-speed', 'tts-volume', 'tts-muted']);
            if (data['tts-speed']) this.playbackSpeed = parseFloat(data['tts-speed']) || 1.0;
            if (data['tts-volume'] !== undefined) this.volume = parseFloat(data['tts-volume']);
            if (data['tts-muted'] !== undefined) this.isMuted = !!data['tts-muted'];
        } catch (e) {
            console.warn('[SOTA Player] Could not load stored settings:', e);
        }
    }

    // ── UI Creation ────────────────────────────────────────────────────────
    createUI() {
        if (this.container && document.body.contains(this.container)) {
            return;
        }

        this.container = document.createElement('div');
        this.container.className = 'sota-audio-player';
        this.container.setAttribute('role', 'region');
        this.container.setAttribute('aria-label', 'SOTA Audio Player');

        this.container.innerHTML = `
            <!-- Main Floating Dock Bar -->
            <div class="sota-player-bar">
                <!-- Left: Track Info & Avatar -->
                <div class="sota-track-info">
                    <div class="sota-track-avatar" title="Locate in chat" id="sota-avatar-btn">
                        <div class="sota-avatar-wave">
                            <span></span><span></span><span></span><span></span>
                        </div>
                    </div>
                    <div class="sota-track-details">
                        <span class="sota-track-title" id="sota-track-title">Speech Audio</span>
                        <div class="sota-track-meta">
                            <span id="sota-voice-label">af_sky</span>
                            <span class="sota-chunk-badge" id="sota-chunk-badge">Part 1/1</span>
                        </div>
                    </div>
                </div>

                <!-- Center: Controls & Scrubber -->
                <div class="sota-center-section">
                    <div class="sota-controls">
                        <button class="sota-btn sota-skip-btn" id="sota-skip-back-btn" title="Rewind 10 seconds (←)">
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M11 17l-5-5 5-5v10z"></path>
                                <path d="M18 17l-5-5 5-5v10z"></path>
                            </svg>
                        </button>
                        <button class="sota-btn sota-play-btn" id="sota-play-btn" title="Play/Pause (Space)">
                            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                                <polygon points="6 4 20 12 6 20 6 4"></polygon>
                            </svg>
                        </button>
                        <button class="sota-btn sota-skip-btn" id="sota-skip-fwd-btn" title="Fast Forward 10 seconds (→)">
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M13 17l5-5-5-5v10z"></path>
                                <path d="M6 17l5-5-5-5v10z"></path>
                            </svg>
                        </button>
                    </div>

                    <!-- Unified Timeline Scrubber -->
                    <div class="sota-timeline-row">
                        <span class="sota-time-current" id="sota-time-current">0:00</span>
                        <div class="sota-scrubber-container" id="sota-scrubber">
                            <div class="sota-scrubber-track">
                                <div class="sota-scrubber-buffered" id="sota-buffered-bar"></div>
                                <div class="sota-scrubber-progress" id="sota-progress-bar"></div>
                                <div class="sota-scrubber-thumb" id="sota-scrubber-thumb"></div>
                            </div>
                            <div class="sota-hover-tooltip" id="sota-hover-tooltip">0:00</div>
                        </div>
                        <span class="sota-time-total" id="sota-time-total">0:00</span>
                    </div>
                </div>

                <!-- Mini Mode Time Display -->
                <span class="sota-mini-time" id="sota-mini-time" style="display:none;">0:00 / 0:00</span>

                <!-- Right: Actions (Speed, Volume, Download, Expand, Minimize, Close) -->
                <div class="sota-actions-right">
                    <!-- Speed Popover -->
                    <div class="sota-speed-wrapper">
                        <button class="sota-speed-btn" id="sota-speed-btn" title="Playback Speed">1.0x</button>
                        <div class="sota-speed-menu" id="sota-speed-menu">
                            <button class="sota-speed-option" data-speed="0.75">0.75x</button>
                            <button class="sota-speed-option is-active" data-speed="1.0">1.0x</button>
                            <button class="sota-speed-option" data-speed="1.25">1.25x</button>
                            <button class="sota-speed-option" data-speed="1.5">1.5x</button>
                            <button class="sota-speed-option" data-speed="1.75">1.75x</button>
                            <button class="sota-speed-option" data-speed="2.0">2.0x</button>
                        </div>
                    </div>

                    <!-- Volume Slider Popup -->
                    <div class="sota-volume-wrapper">
                        <button class="sota-btn" id="sota-volume-btn" title="Volume (Mute: M)">
                            <svg id="sota-vol-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                                <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                            </svg>
                        </button>
                        <div class="sota-volume-slider-box" id="sota-volume-box">
                            <input type="range" class="sota-volume-range" id="sota-volume-range" min="0" max="1" step="0.05" value="1">
                        </div>
                    </div>

                    <!-- Download Combined MP3 -->
                    <button class="sota-btn sota-download-btn" id="sota-download-btn" title="Download Audio (.mp3)">
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="7 10 12 15 17 10"></polyline>
                            <line x1="12" y1="15" x2="12" y2="3"></line>
                        </svg>
                    </button>

                    <!-- Expand / Studio Toggle -->
                    <button class="sota-btn" id="sota-expand-btn" title="Studio View / Waveform">
                        <svg id="sota-expand-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="18 15 12 9 6 15"></polyline>
                        </svg>
                    </button>

                    <!-- Minimize Toggle (Mini Dynamic Island) -->
                    <button class="sota-btn" id="sota-mini-btn" title="Minimize / Dynamic Island">
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <line x1="5" y1="12" x2="19" y2="12"></line>
                        </svg>
                    </button>

                    <!-- Close & Stop -->
                    <button class="sota-btn" id="sota-close-btn" title="Close player (Esc)">
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>
            </div>

            <!-- Mode 3: Expanded Studio Drawer -->
            <div class="sota-studio-drawer" id="sota-studio-drawer">
                <!-- Interactive Waveform Canvas -->
                <div class="sota-waveform-container">
                    <canvas class="sota-waveform-canvas" id="sota-waveform-canvas"></canvas>
                </div>

                <!-- Chunk Segment Pills -->
                <div class="sota-chunks-row" id="sota-chunks-row"></div>

                <!-- Read-Along Transcript -->
                <div class="sota-transcript-box" id="sota-transcript-box">
                    <div id="sota-transcript-text"></div>
                </div>
            </div>
        `;

        document.body.appendChild(this.container);
        this.cacheDOMElements();
        this.attachEventListeners();
        window.addEventListener('keydown', this.boundKeyDown);
    }

    cacheDOMElements() {
        this.dom = {
            container: this.container,
            avatarBtn: this.container.querySelector('#sota-avatar-btn'),
            trackTitle: this.container.querySelector('#sota-track-title'),
            voiceLabel: this.container.querySelector('#sota-voice-label'),
            chunkBadge: this.container.querySelector('#sota-chunk-badge'),
            playBtn: this.container.querySelector('#sota-play-btn'),
            skipBackBtn: this.container.querySelector('#sota-skip-back-btn'),
            skipFwdBtn: this.container.querySelector('#sota-skip-fwd-btn'),
            timeCurrent: this.container.querySelector('#sota-time-current'),
            timeTotal: this.container.querySelector('#sota-time-total'),
            miniTime: this.container.querySelector('#sota-mini-time'),
            scrubber: this.container.querySelector('#sota-scrubber'),
            progressBar: this.container.querySelector('#sota-progress-bar'),
            bufferedBar: this.container.querySelector('#sota-buffered-bar'),
            scrubberThumb: this.container.querySelector('#sota-scrubber-thumb'),
            hoverTooltip: this.container.querySelector('#sota-hover-tooltip'),
            speedBtn: this.container.querySelector('#sota-speed-btn'),
            speedMenu: this.container.querySelector('#sota-speed-menu'),
            volumeBtn: this.container.querySelector('#sota-volume-btn'),
            volIcon: this.container.querySelector('#sota-vol-icon'),
            volumeBox: this.container.querySelector('#sota-volume-box'),
            volumeRange: this.container.querySelector('#sota-volume-range'),
            downloadBtn: this.container.querySelector('#sota-download-btn'),
            expandBtn: this.container.querySelector('#sota-expand-btn'),
            expandIcon: this.container.querySelector('#sota-expand-icon'),
            miniBtn: this.container.querySelector('#sota-mini-btn'),
            closeBtn: this.container.querySelector('#sota-close-btn'),
            waveformCanvas: this.container.querySelector('#sota-waveform-canvas'),
            chunksRow: this.container.querySelector('#sota-chunks-row'),
            transcriptBox: this.container.querySelector('#sota-transcript-box'),
            transcriptText: this.container.querySelector('#sota-transcript-text')
        };
    }

    attachEventListeners() {
        // Play / Pause
        this.dom.playBtn.addEventListener('click', () => this.togglePlayPause());

        // Skip
        this.dom.skipBackBtn.addEventListener('click', () => this.skip(-10));
        this.dom.skipFwdBtn.addEventListener('click', () => this.skip(10));

        // Locate in chat
        this.dom.avatarBtn.addEventListener('click', () => this.locateInChat());

        // Scrubber
        this.dom.scrubber.addEventListener('mousedown', (e) => this.handleScrubStart(e));
        this.dom.scrubber.addEventListener('mousemove', (e) => this.handleScrubHover(e));

        // Speed Menu Toggle & Selection
        this.dom.speedBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.dom.speedMenu.classList.toggle('is-open');
        });

        this.dom.speedMenu.querySelectorAll('.sota-speed-option').forEach(opt => {
            opt.addEventListener('click', (e) => {
                e.stopPropagation();
                const speed = parseFloat(opt.dataset.speed);
                this.setSpeed(speed);
                this.dom.speedMenu.classList.remove('is-open');
            });
        });

        document.addEventListener('click', (e) => {
            if (this.dom.speedMenu && !this.dom.speedMenu.contains(e.target) && e.target !== this.dom.speedBtn) {
                this.dom.speedMenu.classList.remove('is-open');
            }
        });

        // Volume
        this.dom.volumeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleMute();
        });

        this.dom.volumeRange.addEventListener('input', (e) => {
            this.setVolume(parseFloat(e.target.value));
        });

        // Download
        this.dom.downloadBtn.addEventListener('click', () => this.download());

        // Modes: Expand & Mini
        this.dom.expandBtn.addEventListener('click', () => this.toggleExpand());
        this.dom.miniBtn.addEventListener('click', () => this.toggleMinimize());

        // Close
        this.dom.closeBtn.addEventListener('click', () => this.hide());
    }

    // ── Load Playlist & Metadata ───────────────────────────────────────────
    async load(playlistUrls, options = {}) {
        if (typeof options === 'boolean') {
            options = { autoplay: options };
        }

        this.createUI();
        this.stopCurrentAudio();

        if (!playlistUrls || playlistUrls.length === 0) {
            console.warn('[SOTA Player] No audio URLs provided.');
            return;
        }

        this.chunkUrls = playlistUrls;
        this.metadata = {
            text: options.text || '',
            chunks: options.chunks || [options.text || ''],
            voice: options.voice || 'af_sky',
            modelLabel: options.modelLabel || 'TTS Model',
            sourceButton: options.sourceButton || null,
            messageElement: options.messageElement || null
        };

        this.show();

        // Format voice display nicely
        const formatVoiceName = (v) => {
            if (!v) return 'Voice';
            if (v === 'ka-GE-EkaNeural') return '🇬🇪 ეკა (ქართული)';
            if (v === 'ka-GE-GiorgiNeural') return '🇬🇪 გიორგი (ქართული)';
            if (v === 'auto') return '🌐 Auto (ავტომატური)';
            if (v === 'en-US-JennyNeural') return '🇺🇸 Jenny (English)';
            if (v === 'en-US-GuyNeural') return '🇺🇸 Guy (English)';
            if (v === 'ru-RU-SvetlanaNeural') return '🇷🇺 Svetlana (Русский)';
            if (v === 'ru-RU-DmitryNeural') return '🇷🇺 Dmitry (Русский)';
            if (v === 'de-DE-KatjaNeural') return '🇩🇪 Katja (Deutsch)';
            if (v === 'fr-FR-DeniseNeural') return '🇫🇷 Denise (Français)';
            if (v === 'es-ES-ElviraNeural') return '🇪🇸 Elvira (Español)';
            return v;
        };

        // Update labels
        this.dom.voiceLabel.textContent = `${this.metadata.modelLabel} · ${formatVoiceName(this.metadata.voice)}`;
        this.dom.chunkBadge.textContent = `Part 1/${playlistUrls.length}`;
        this.dom.trackTitle.textContent = this.truncateText(this.metadata.text || 'Speech Audio', 28);

        // Load Audio Elements and compute cumulative durations
        const loadedAudios = await Promise.all(
            playlistUrls.map(url => {
                return new Promise((resolve) => {
                    const audio = new Audio(url);
                    audio.preload = 'auto';
                    audio.addEventListener('loadedmetadata', () => resolve(audio), { once: true });
                    audio.addEventListener('error', () => {
                        console.error('[SOTA Player] Failed to load audio segment:', url);
                        resolve(audio);
                    }, { once: true });
                });
            })
        );

        this.playlist = loadedAudios;
        this.chunkDurations = loadedAudios.map(a => a.duration || 0);
        this.chunkStarts = [];
        let runningTotal = 0;
        for (let i = 0; i < this.chunkDurations.length; i++) {
            this.chunkStarts.push(runningTotal);
            runningTotal += this.chunkDurations[i];
        }
        this.totalDuration = runningTotal;

        // Build ElevenReader Sentence/Word Timing Model
        this.buildTranscriptModel();
        this.renderTranscript();
        this.renderChunkPills();
        this.updateTimeDisplay(0);

        // Apply settings
        this.setSpeed(this.playbackSpeed);
        this.setVolume(this.volume);
        if (this.isMuted) this.muteAudio();

        // Switch to track 0
        this.currentTrack = 0;
        this.loadTrack(0);

        if (options.autoplay !== false) {
            this.play();
        }
    }

    loadTrack(index) {
        if (index < 0 || index >= this.playlist.length) return;

        if (this.audio) {
            this.audio.pause();
            this.audio.onended = null;
            this.audio.ontimeupdate = null;
        }

        this.currentTrack = index;
        this.audio = this.playlist[index];
        this.audio.playbackRate = this.playbackSpeed;
        this.audio.volume = this.isMuted ? 0 : this.volume;

        this.audio.onended = () => this.playNext();

        // Update chunk badges & pills
        if (this.dom.chunkBadge) {
            this.dom.chunkBadge.textContent = `Part ${index + 1}/${this.playlist.length}`;
        }
        this.highlightActiveChunk(index);
    }

    playNext() {
        if (this.currentTrack + 1 < this.playlist.length) {
            this.loadTrack(this.currentTrack + 1);
            this.play();
        } else {
            // Finished entire playlist
            this.pause();
            this.seekGlobal(0);
        }
    }

    // ── Playback Controls ──────────────────────────────────────────────────
    play() {
        if (!this.audio || this.playlist.length === 0) return;

        this.audio.play().then(() => {
            if (this.container) {
                this.container.classList.add('is-playing');
            }
            if (this.dom && this.dom.playBtn) {
                this.dom.playBtn.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                        <rect x="6" y="4" width="4" height="16" rx="1"></rect>
                        <rect x="14" y="4" width="4" height="16" rx="1"></rect>
                    </svg>
                `;
                this.dom.playBtn.title = 'Pause (Space)';
            }

            // Update chat source message
            this.setChatMessageActive(true);

            this.startProgressLoop();
            this.startVisualizer();
        }).catch(err => {
            console.warn('[SOTA Player] Autoplay blocked or failed:', err);
        });
    }

    pause() {
        if (this.audio) {
            this.audio.pause();
        }
        if (this.container) {
            this.container.classList.remove('is-playing');
        }
        if (this.dom && this.dom.playBtn) {
            this.dom.playBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <polygon points="6 4 20 12 6 20 6 4"></polygon>
                </svg>
            `;
            this.dom.playBtn.title = 'Play (Space)';
        }

        this.setChatMessageActive(false);

        if (this.animationFrameId) {
            cancelAnimationFrame(this.animationFrameId);
            this.animationFrameId = null;
        }
        if (this.visualizerId) {
            cancelAnimationFrame(this.visualizerId);
            this.visualizerId = null;
        }
    }

    togglePlayPause() {
        if (this.isPlaying()) {
            this.pause();
        } else {
            this.play();
        }
    }

    isPlaying() {
        return this.audio && !this.audio.paused;
    }

    stopCurrentAudio() {
        this.pause();
        if (this.audio) {
            this.audio.onended = null;
            this.audio.ontimeupdate = null;
            this.audio = null;
        }
        if (this.chunkUrls && this.chunkUrls.length > 0) {
            this.chunkUrls.forEach(url => URL.revokeObjectURL(url));
            this.chunkUrls = [];
        }
        this.playlist = [];
        this.chunkDurations = [];
        this.chunkStarts = [];
        this.totalDuration = 0;
        this.currentTrack = 0;
        this.transcriptSentences = [];
        this.currentActiveSentenceIndex = -1;
        this.currentActiveWordIndex = -1;
        this.setChatMessageActive(false);
    }

    // ── Unified Timeline & Scrubbing ───────────────────────────────────────
    getGlobalCurrentTime() {
        if (!this.audio) return 0;
        const chunkStart = this.chunkStarts[this.currentTrack] || 0;
        return chunkStart + (this.audio.currentTime || 0);
    }

    seekGlobal(targetTime) {
        if (this.totalDuration <= 0) return;
        const clamped = Math.max(0, Math.min(targetTime, this.totalDuration));

        // Find target chunk index
        let targetIndex = 0;
        for (let i = this.chunkStarts.length - 1; i >= 0; i--) {
            if (clamped >= this.chunkStarts[i]) {
                targetIndex = i;
                break;
            }
        }

        const offsetInChunk = clamped - this.chunkStarts[targetIndex];
        const wasPlaying = this.isPlaying();

        if (targetIndex !== this.currentTrack) {
            this.loadTrack(targetIndex);
        }

        this.audio.currentTime = offsetInChunk;
        this.updateTimeDisplay(clamped);

        if (wasPlaying) {
            this.play();
        }
    }

    skip(seconds) {
        const currentTime = this.getGlobalCurrentTime();
        this.seekGlobal(currentTime + seconds);
    }

    startProgressLoop() {
        if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);

        const loop = () => {
            if (this.isPlaying() && !this.isDragging) {
                const globalTime = this.getGlobalCurrentTime();
                this.updateTimeDisplay(globalTime);
            }
            if (this.isPlaying()) {
                this.animationFrameId = requestAnimationFrame(loop);
            }
        };
        this.animationFrameId = requestAnimationFrame(loop);
    }

    updateTimeDisplay(currentTime) {
        if (!this.dom || !this.dom.progressBar) return;

        const pct = this.totalDuration > 0 ? (currentTime / this.totalDuration) * 100 : 0;
        this.dom.progressBar.style.width = `${pct}%`;
        if (this.dom.scrubberThumb) this.dom.scrubberThumb.style.left = `${pct}%`;

        const curStr = this.formatTime(currentTime);
        const totStr = this.formatTime(this.totalDuration);

        if (this.dom.timeCurrent) this.dom.timeCurrent.textContent = curStr;
        if (this.dom.timeTotal) this.dom.timeTotal.textContent = totStr;
        if (this.dom.miniTime) this.dom.miniTime.textContent = `${curStr} / ${totStr}`;

        this.updateHighlights(currentTime);
    }

    formatTime(seconds) {
        if (isNaN(seconds) || seconds < 0) return '0:00';
        const m = Math.floor(seconds / 60);
        const s = Math.floor(seconds % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    }

    handleScrubStart(e) {
        this.isDragging = true;
        if (this.container) this.container.classList.add('is-scrubbing');
        this.calculateScrubPosition(e);

        document.addEventListener('mousemove', this.boundMouseMove);
        document.addEventListener('mouseup', this.boundMouseUp);
    }

    handleScrubMove(e) {
        if (!this.isDragging) return;
        this.calculateScrubPosition(e);
    }

    handleScrubEnd(e) {
        if (!this.isDragging) return;
        this.isDragging = false;
        if (this.container) this.container.classList.remove('is-scrubbing');
        this.calculateScrubPosition(e, true);

        document.removeEventListener('mousemove', this.boundMouseMove);
        document.removeEventListener('mouseup', this.boundMouseUp);
    }

    calculateScrubPosition(e, finalize = false) {
        if (!this.dom || !this.dom.scrubber) return;
        const rect = this.dom.scrubber.getBoundingClientRect();
        const offsetX = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
        const fraction = rect.width > 0 ? offsetX / rect.width : 0;
        const targetTime = fraction * this.totalDuration;

        if (this.dom.progressBar) this.dom.progressBar.style.width = `${fraction * 100}%`;
        if (this.dom.scrubberThumb) this.dom.scrubberThumb.style.left = `${fraction * 100}%`;
        if (this.dom.timeCurrent) this.dom.timeCurrent.textContent = this.formatTime(targetTime);

        if (finalize) {
            this.seekGlobal(targetTime);
        }
    }

    handleScrubHover(e) {
        if (!this.dom || !this.dom.scrubber || !this.dom.hoverTooltip) return;
        const rect = this.dom.scrubber.getBoundingClientRect();
        const offsetX = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
        const fraction = rect.width > 0 ? offsetX / rect.width : 0;
        const hoverTime = fraction * this.totalDuration;

        this.dom.hoverTooltip.style.left = `${offsetX}px`;
        this.dom.hoverTooltip.textContent = this.formatTime(hoverTime);
    }

    // ── Speed & Volume ─────────────────────────────────────────────────────
    setSpeed(speed) {
        this.playbackSpeed = speed;
        if (this.audio) {
            this.audio.playbackRate = speed;
        }
        this.playlist.forEach(a => { a.playbackRate = speed; });

        if (this.dom && this.dom.speedBtn) {
            this.dom.speedBtn.textContent = `${speed.toFixed(speed % 1 === 0 ? 1 : 2)}x`;
        }
        if (this.dom && this.dom.speedMenu) {
            this.dom.speedMenu.querySelectorAll('.sota-speed-option').forEach(opt => {
                opt.classList.toggle('is-active', parseFloat(opt.dataset.speed) === speed);
            });
        }

        chrome.storage.local.set({ 'tts-speed': speed });
    }

    setVolume(vol) {
        this.volume = Math.max(0, Math.min(vol, 1));
        this.isMuted = this.volume === 0;

        if (this.audio) {
            this.audio.volume = this.volume;
        }
        this.playlist.forEach(a => { a.volume = this.volume; });

        if (this.dom && this.dom.volumeRange) {
            this.dom.volumeRange.value = this.volume;
            this.updateVolumeIcon();
        }

        chrome.storage.local.set({ 'tts-volume': this.volume, 'tts-muted': this.isMuted });
    }

    toggleMute() {
        if (this.isMuted) {
            this.isMuted = false;
            const restoreVol = this.volume > 0 ? this.volume : 0.8;
            this.setVolume(restoreVol);
        } else {
            this.isMuted = true;
            if (this.audio) this.audio.volume = 0;
            this.playlist.forEach(a => { a.volume = 0; });
            if (this.dom && this.dom.volumeRange) {
                this.dom.volumeRange.value = 0;
            }
            this.updateVolumeIcon();
            chrome.storage.local.set({ 'tts-muted': true });
        }
    }

    muteAudio() {
        if (this.audio) this.audio.volume = 0;
        this.playlist.forEach(a => { a.volume = 0; });
        this.updateVolumeIcon();
    }

    updateVolumeIcon() {
        if (!this.dom || !this.dom.volIcon) return;
        if (this.isMuted || this.volume === 0) {
            this.dom.volIcon.innerHTML = `
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                <line x1="23" y1="9" x2="17" y2="15"></line>
                <line x1="17" y1="9" x2="23" y2="15"></line>
            `;
        } else if (this.volume < 0.5) {
            this.dom.volIcon.innerHTML = `
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
            `;
        } else {
            this.dom.volIcon.innerHTML = `
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>
            `;
        }
    }

    // ── Display Modes: Docked, Mini, Studio ─────────────────────────────────
    toggleMinimize() {
        if (this.displayMode === 'mini') {
            this.setDisplayMode('docked');
        } else {
            this.setDisplayMode('mini');
        }
    }

    toggleExpand() {
        if (this.displayMode === 'expanded') {
            this.setDisplayMode('docked');
        } else {
            this.setDisplayMode('expanded');
        }
    }

    setDisplayMode(mode) {
        this.displayMode = mode;
        this.container.classList.remove('is-mini', 'is-expanded');

        if (mode === 'mini') {
            this.container.classList.add('is-mini');
            this.dom.miniTime.style.display = 'inline-block';
            this.dom.miniBtn.title = 'Restore player';
            this.dom.miniBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="15 3 21 3 21 9"></polyline>
                    <polyline points="9 21 3 21 3 15"></polyline>
                    <line x1="21" y1="3" x2="14" y2="10"></line>
                    <line x1="3" y1="21" x2="10" y2="14"></line>
                </svg>
            `;
        } else if (mode === 'expanded') {
            this.container.classList.add('is-expanded');
            this.dom.miniTime.style.display = 'none';
            this.dom.expandIcon.setAttribute('points', '6 9 12 15 18 9');
            this.dom.expandBtn.title = 'Collapse Studio';
            this.initCanvasSize();
        } else {
            // 'docked'
            this.dom.miniTime.style.display = 'none';
            this.dom.expandIcon.setAttribute('points', '18 15 12 9 6 15');
            this.dom.expandBtn.title = 'Studio View / Waveform';
            this.dom.miniBtn.title = 'Minimize / Dynamic Island';
            this.dom.miniBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12"></line>
                </svg>
            `;
        }
    }

    // ── Live Waveform Canvas Visualizer ──────────────────────────────────────
    initCanvasSize() {
        const canvas = this.dom.waveformCanvas;
        if (!canvas) return;
        const rect = canvas.parentElement.getBoundingClientRect();
        canvas.width = (rect.width || 600) * window.devicePixelRatio;
        canvas.height = (rect.height || 70) * window.devicePixelRatio;
    }

    startVisualizer() {
        if (this.visualizerId) cancelAnimationFrame(this.visualizerId);

        const canvas = this.dom.waveformCanvas;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');

        let phase = 0;

        const draw = () => {
            if (!this.isPlaying()) return;

            const w = canvas.width;
            const h = canvas.height;
            ctx.clearRect(0, 0, w, h);

            const numBars = 50;
            const barWidth = (w / numBars) * 0.65;
            const gap = (w / numBars) * 0.35;
            phase += 0.08 * this.playbackSpeed;

            // Gradient for waveform
            const grad = ctx.createLinearGradient(0, 0, w, 0);
            grad.addColorStop(0, '#3b82f6');
            grad.addColorStop(0.5, '#8b5cf6');
            grad.addColorStop(1, '#ec4899');

            ctx.fillStyle = grad;

            for (let i = 0; i < numBars; i++) {
                // Harmonic wave synthesis for smooth organic audio effect
                const sin1 = Math.sin(phase + i * 0.2);
                const sin2 = Math.cos(phase * 1.4 + i * 0.35);
                const combined = (Math.abs(sin1 * 0.6 + sin2 * 0.4));
                const barHeight = Math.max(6 * window.devicePixelRatio, combined * (h * 0.75));

                const x = i * (barWidth + gap) + gap / 2;
                const y = (h - barHeight) / 2;

                ctx.beginPath();
                if (ctx.roundRect) {
                    ctx.roundRect(x, y, barWidth, barHeight, 4 * window.devicePixelRatio);
                } else {
                    ctx.rect(x, y, barWidth, barHeight);
                }
                ctx.fill();
            }

            this.visualizerId = requestAnimationFrame(draw);
        };

        this.visualizerId = requestAnimationFrame(draw);
    }

    // ── ElevenReader-style Read-Along Transcript & Timing Model ─────────────
    buildTranscriptModel() {
        this.transcriptSentences = [];
        this.currentActiveSentenceIndex = -1;
        this.currentActiveWordIndex = -1;

        if (!this.metadata.chunks || this.metadata.chunks.length === 0) {
            this.metadata.chunks = [this.metadata.text || ''];
        }

        for (let chunkIdx = 0; chunkIdx < this.metadata.chunks.length; chunkIdx++) {
            const chunkText = this.metadata.chunks[chunkIdx];
            if (!chunkText || !chunkText.trim()) continue;

            const chunkStart = this.chunkStarts[chunkIdx] || 0;
            const chunkDuration = this.chunkDurations[chunkIdx] || 1;

            // Split chunk into sentences / clauses by punctuation boundaries
            const rawSentences = chunkText.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean);
            if (rawSentences.length === 0) continue;

            // First pass: compute pacing weights for each word
            let chunkTotalWeight = 0;
            const sentenceWordModels = rawSentences.map(sText => {
                const rawWords = sText.split(/\s+/).filter(Boolean);
                const wordsData = rawWords.map(w => {
                    const cleanLen = w.replace(/[^\p{L}\p{N}]/gu, '').length || w.length;
                    let weight = Math.max(2, cleanLen);
                    if (/[,;:—\-]/.test(w)) weight += 3;
                    if (/[.!?]/.test(w)) weight += 6;
                    chunkTotalWeight += weight;
                    return {
                        text: w,
                        weight: weight,
                        startTime: 0,
                        endTime: 0
                    };
                });
                return {
                    text: sText,
                    words: wordsData,
                    chunkIndex: chunkIdx,
                    startTime: 0,
                    endTime: 0
                };
            });

            // Second pass: assign exact start and end timestamps proportional to audio duration
            let runningTime = chunkStart;
            const safeTotalWeight = chunkTotalWeight > 0 ? chunkTotalWeight : 1;

            sentenceWordModels.forEach(sModel => {
                if (sModel.words.length === 0) return;
                sModel.startTime = runningTime;
                sModel.words.forEach(wModel => {
                    const wordDuration = (wModel.weight / safeTotalWeight) * chunkDuration;
                    wModel.startTime = runningTime;
                    wModel.endTime = runningTime + wordDuration;
                    runningTime += wordDuration;
                });
                sModel.endTime = runningTime;
                this.transcriptSentences.push(sModel);
            });
        }
    }

    renderTranscript() {
        if (!this.dom || !this.dom.transcriptText) return;
        this.dom.transcriptText.innerHTML = '';

        if (!this.transcriptSentences || this.transcriptSentences.length === 0) {
            const fallback = document.createElement('span');
            fallback.className = 'sota-sentence';
            fallback.textContent = this.metadata.text || 'No transcript available.';
            this.dom.transcriptText.appendChild(fallback);
            return;
        }

        this.currentActiveSentenceIndex = -1;
        this.currentActiveWordIndex = -1;

        this.transcriptSentences.forEach((sModel, sIdx) => {
            const sSpan = document.createElement('span');
            sSpan.className = 'sota-sentence';
            sSpan.dataset.sentenceIndex = sIdx;
            sSpan.title = 'Click to play from here';

            sModel.element = sSpan;

            sModel.words.forEach((wModel, wIdx) => {
                const wSpan = document.createElement('span');
                wSpan.className = 'sota-word';
                wSpan.dataset.sentenceIndex = sIdx;
                wSpan.dataset.wordIndex = wIdx;
                wSpan.textContent = wModel.text;

                wSpan.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.seekGlobal(wModel.startTime);
                    this.play();
                });

                wModel.element = wSpan;
                sSpan.appendChild(wSpan);
                sSpan.appendChild(document.createTextNode(' '));
            });

            sSpan.addEventListener('click', () => {
                this.seekGlobal(sModel.startTime);
                this.play();
            });

            this.dom.transcriptText.appendChild(sSpan);
        });
    }

    updateHighlights(currentTime) {
        if (!this.transcriptSentences || this.transcriptSentences.length === 0) return;

        // Find active sentence
        let activeSIdx = -1;
        for (let i = 0; i < this.transcriptSentences.length; i++) {
            const s = this.transcriptSentences[i];
            if (currentTime >= s.startTime && currentTime < s.endTime) {
                activeSIdx = i;
                break;
            }
        }

        // Clamp to last sentence if near end
        if (activeSIdx === -1 && currentTime >= (this.transcriptSentences[0]?.startTime || 0)) {
            activeSIdx = this.transcriptSentences.length - 1;
        }

        if (activeSIdx !== this.currentActiveSentenceIndex) {
            // Un-highlight previous sentence
            if (this.currentActiveSentenceIndex >= 0 && this.transcriptSentences[this.currentActiveSentenceIndex]?.element) {
                const prev = this.transcriptSentences[this.currentActiveSentenceIndex];
                prev.element.classList.remove('is-current-sentence');
                prev.words.forEach(w => {
                    if (w.element) w.element.classList.remove('is-current-word', 'is-passed');
                });
            }

            this.currentActiveSentenceIndex = activeSIdx;

            if (activeSIdx >= 0) {
                const s = this.transcriptSentences[activeSIdx];
                if (s && s.element) {
                    s.element.classList.add('is-current-sentence');
                    this.scrollSentenceIntoView(s.element);
                }
            }
        }

        // Update word-level highlighting within active sentence
        if (activeSIdx >= 0) {
            const s = this.transcriptSentences[activeSIdx];
            let activeWIdx = -1;
            for (let j = 0; j < s.words.length; j++) {
                const w = s.words[j];
                if (currentTime >= w.startTime && currentTime <= w.endTime) {
                    activeWIdx = j;
                    break;
                }
            }

            if (activeWIdx !== this.currentActiveWordIndex) {
                this.currentActiveWordIndex = activeWIdx;
                s.words.forEach((w, idx) => {
                    if (!w.element) return;
                    if (idx === activeWIdx) {
                        w.element.classList.add('is-current-word');
                        w.element.classList.remove('is-passed');
                    } else if (activeWIdx !== -1 && idx < activeWIdx) {
                        w.element.classList.remove('is-current-word');
                        w.element.classList.add('is-passed');
                    } else {
                        w.element.classList.remove('is-current-word', 'is-passed');
                    }
                });
            }
        }
    }

    scrollSentenceIntoView(element) {
        if (!this.dom || !this.dom.transcriptBox || !element) return;
        const box = this.dom.transcriptBox;
        const boxRect = box.getBoundingClientRect();
        const elemRect = element.getBoundingClientRect();

        if (elemRect.top < boxRect.top + 10 || elemRect.bottom > boxRect.bottom - 10) {
            const targetScrollTop = box.scrollTop + (elemRect.top - boxRect.top) - (boxRect.height / 2) + (elemRect.height / 2);
            box.scrollTo({
                top: Math.max(0, targetScrollTop),
                behavior: 'smooth'
            });
        }
    }

    renderChunkPills() {
        this.dom.chunksRow.innerHTML = '';
        if (this.playlist.length <= 1) return;

        this.playlist.forEach((_, index) => {
            const pill = document.createElement('button');
            pill.className = `sota-chunk-pill ${index === this.currentTrack ? 'is-active' : ''}`;
            pill.dataset.chunkIndex = index;
            const dur = this.formatTime(this.chunkDurations[index] || 0);
            pill.textContent = `Part ${index + 1} (${dur})`;
            pill.addEventListener('click', () => {
                this.seekGlobal(this.chunkStarts[index] || 0);
                this.play();
            });
            this.dom.chunksRow.appendChild(pill);
        });
    }

    highlightActiveChunk(index) {
        if (!this.dom || !this.dom.chunksRow) return;
        this.dom.chunksRow.querySelectorAll('.sota-chunk-pill').forEach(p => {
            p.classList.toggle('is-active', parseInt(p.dataset.chunkIndex, 10) === index);
        });
    }

    locateInChat() {
        const msg = this.metadata.messageElement;
        if (msg) {
            msg.scrollIntoView({ behavior: 'smooth', block: 'center' });
            msg.classList.add('tts-playing');
            setTimeout(() => {
                if (!this.isPlaying()) msg.classList.remove('tts-playing');
            }, 2500);
        }
    }

    setChatMessageActive(active) {
        const msg = this.metadata.messageElement;
        const btn = this.metadata.sourceButton;

        if (msg) {
            msg.classList.toggle('tts-playing', active);
        }

        if (btn) {
            btn.classList.toggle('is-playing', active);
            if (active) {
                btn.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                        <rect x="6" y="4" width="4" height="16" rx="1"></rect>
                        <rect x="14" y="4" width="4" height="16" rx="1"></rect>
                    </svg>
                `;
                btn.title = 'Pause Audio';
            } else {
                btn.innerHTML = window.getPlayIconSvg ? window.getPlayIconSvg() : `
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polygon points="5 3 19 12 5 21 5 3"></polygon>
                    </svg>
                `;
                btn.title = 'Play TTS';
            }
        }
    }

    // ── Download Combined Audio ─────────────────────────────────────────────
    async download() {
        if (!this.chunkUrls || this.chunkUrls.length === 0) return;

        try {
            const blobs = await Promise.all(this.chunkUrls.map(async (url) => {
                const res = await fetch(url);
                return res.blob();
            }));

            const combinedBlob = new Blob(blobs, { type: 'audio/mpeg' });
            const dlUrl = URL.createObjectURL(combinedBlob);
            const a = document.createElement('a');
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            a.href = dlUrl;
            a.download = `speech-${this.metadata.voice || 'tts'}-${timestamp}.mp3`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(dlUrl), 2000);
        } catch (e) {
            console.error('[SOTA Player] Download failed:', e);
            alert('Failed to download audio file.');
        }
    }

    // ── Hotkeys ─────────────────────────────────────────────────────────────
    handleKeyDown(e) {
        // Ignore hotkeys when user is actively typing in input or textarea
        const tag = document.activeElement ? document.activeElement.tagName : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement && document.activeElement.isContentEditable)) {
            return;
        }

        if (!this.container || this.container.style.display === 'none') return;

        switch (e.code) {
            case 'Space':
                e.preventDefault();
                this.togglePlayPause();
                break;
            case 'ArrowLeft':
                e.preventDefault();
                this.skip(e.shiftKey ? -30 : -10);
                break;
            case 'ArrowRight':
                e.preventDefault();
                this.skip(e.shiftKey ? 30 : 10);
                break;
            case 'ArrowUp':
                e.preventDefault();
                this.setVolume(this.volume + 0.1);
                break;
            case 'ArrowDown':
                e.preventDefault();
                this.setVolume(this.volume - 0.1);
                break;
            case 'KeyM':
                e.preventDefault();
                this.toggleMute();
                break;
            case 'BracketLeft':
                e.preventDefault();
                this.changeSpeedStep(-0.25);
                break;
            case 'BracketRight':
                e.preventDefault();
                this.changeSpeedStep(0.25);
                break;
            case 'Escape':
                e.preventDefault();
                if (this.displayMode === 'expanded') {
                    this.setDisplayMode('docked');
                } else if (this.displayMode === 'docked') {
                    this.setDisplayMode('mini');
                } else {
                    this.hide();
                }
                break;
        }
    }

    changeSpeedStep(delta) {
        const nextSpeed = Math.max(0.5, Math.min(3.0, Math.round((this.playbackSpeed + delta) * 100) / 100));
        this.setSpeed(nextSpeed);
    }

    // ── Visibility & Cleanup ────────────────────────────────────────────────
    show() {
        if (!this.container) this.createUI();
        this.container.style.display = 'block';
    }

    hide() {
        this.stopCurrentAudio();
        if (this.container) {
            this.container.style.display = 'none';
        }
    }

    destroy() {
        this.hide();
        window.removeEventListener('keydown', this.boundKeyDown);
        if (this.container) {
            this.container.remove();
            this.container = null;
        }
        window.sotaAudioPlayerInstance = null;
    }

    truncateText(str, maxLen = 30) {
        if (!str) return '';
        return str.length > maxLen ? str.slice(0, maxLen) + '…' : str;
    }
}

// Global exposure for extension scripts
window.AudioPlayerPopup = AudioPlayerPopup;
window.SotaAudioPlayer = AudioPlayerPopup;