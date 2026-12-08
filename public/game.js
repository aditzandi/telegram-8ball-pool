(() => {
    // Telegram Mini App SDK initialization
    const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
    if (tg) {
        tg.ready();
        tg.expand();
    }

    const tgUser = tg && tg.initDataUnsafe && tg.initDataUnsafe.user ? tg.initDataUnsafe.user : null;
    const localPlayerName = tgUser
        ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')
        : `Player_${Math.floor(100 + Math.random() * 900)}`;

    const myPhoto = (tgUser && tgUser.photo_url) || '';

    function initialsOf(name) {
        return (name || '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
    }

    // Shows a profile photo; falls back to initials/emoji if missing or failed to load
    function setAvatar(prefix, url, name, emoji) {
        const img = document.getElementById(prefix + '-img');
        const fb = document.getElementById(prefix + '-fb');
        if (!img || !fb) return;
        const showFallback = () => {
            img.classList.add('hidden');
            fb.textContent = emoji || initialsOf(name) || '🎱';
            fb.classList.remove('hidden');
        };
        if (url) {
            img.onerror = showFallback;
            img.onload = () => {
                img.classList.remove('hidden');
                fb.classList.add('hidden');
            };
            img.referrerPolicy = 'no-referrer';
            img.src = url;
        } else {
            showFallback();
        }
    }

    function haptic(type = 'light') {
        if (tg && tg.HapticFeedback) {
            if (type === 'success' || type === 'error') {
                tg.HapticFeedback.notificationOccurred(type);
            } else {
                tg.HapticFeedback.impactOccurred(type);
            }
        }
    }

    // Logical table dimensions (Portrait full-screen for mobile)
    const LOGICAL_W = 400;
    const LOGICAL_H = 740;
    const CUSHION = 32;
    const BALL_R = 11;
    const POCKET_R = 20;
    const FRICTION = 0.988;
    const STOP_SPEED = 0.06;

    const TABLE_BOUNDS = {
        left: CUSHION,
        right: LOGICAL_W - CUSHION,
        top: CUSHION,
        bottom: LOGICAL_H - CUSHION,
    };

    const POCKETS = [
        { x: CUSHION, y: CUSHION },
        { x: LOGICAL_W - CUSHION, y: CUSHION },
        { x: CUSHION - 4, y: LOGICAL_H / 2 },
        { x: LOGICAL_W - CUSHION + 4, y: LOGICAL_H / 2 },
        { x: CUSHION, y: LOGICAL_H - CUSHION },
        { x: LOGICAL_W - CUSHION, y: LOGICAL_H - CUSHION },
    ];

    const BALL_COLORS = {
        0: '#ffffff',
        1: '#f4c542',
        2: '#2563eb',
        3: '#dc2626',
        4: '#7c3aed',
        5: '#ea580c',
        6: '#16a34a',
        7: '#991b1b',
        8: '#111827',
        9: '#f4c542',
        10: '#2563eb',
        11: '#dc2626',
        12: '#7c3aed',
        13: '#ea580c',
        14: '#16a34a',
        15: '#991b1b',
    };

    // DOM elements
    const canvas = document.getElementById('pool-canvas');
    const ctx = canvas.getContext('2d');
    const powerSlider = document.getElementById('power-slider');
    const shootBtn = document.getElementById('shoot-btn');
    const lobbyOverlay = document.getElementById('lobby-overlay');
    const gameoverOverlay = document.getElementById('gameover-overlay');
    const playBtn = document.getElementById('play-btn');
    const cancelBtn = document.getElementById('cancel-btn');
    const rematchBtn = document.getElementById('rematch-btn');
    const lobbyStatus = document.getElementById('lobby-status');
    const statusText = document.getElementById('status-text');
    const ballInHandBanner = document.getElementById('ball-in-hand-banner');
    const toastEl = document.getElementById('toast');

    // Navigation & Economy DOM
    const topBar = document.getElementById('top-bar');
    const bottomNav = document.getElementById('bottom-nav');
    const gameLobby = document.getElementById('game-lobby');
    const gameArena = document.getElementById('game-arena');
    let selectedStake = 25;
    document.querySelectorAll('.stake-opt').forEach((btn) => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.stake-opt').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            selectedStake = Number(btn.dataset.stake) || 25;
        });
    });
    const navBtns = document.querySelectorAll('.nav-btn');
    const tabViews = document.querySelectorAll('.tab-view');

    const isDevMode = new URLSearchParams(location.search).has('dev');
    let coins = isDevMode ? 99999 : 0;
    let wins = 0;
    let losses = 0;
    let spinTickets = 0;
    let currentStake = 25;
    let currentPrize = 50;

    // 7-Day Check-in & Cue Shop State
    const CHECKIN_REWARDS = [5, 10, 15, 15, 20, 25, 45];
    let checkinDay = Number(localStorage.getItem('pool_checkin_day') ?? 0);
    let lastCheckinDate = localStorage.getItem('pool_checkin_date') ?? '';

    const CUES = [
        { id: 'classic', name: 'Classic Wood', price: 0, aimMult: 0.65, powerMult: 1.0, shaft: '#e6b87d', wrap: '#3b1c0a', desc: 'Standard Cue (Free)' },
        { id: 'carbon', name: 'Carbon Pro', price: 300, aimMult: 0.85, powerMult: 1.05, shaft: '#94a3b8', wrap: '#0f172a', desc: 'AIM +25% • Power +5%' },
        { id: 'emerald', name: 'Emerald Elite', price: 800, aimMult: 1.0, powerMult: 1.1, shaft: '#34d399', wrap: '#064e3b', desc: 'AIM +50% • Power +10%' },
        { id: 'legend', name: 'Dragon Legend', price: 2000, aimMult: 1.3, powerMult: 1.15, shaft: '#fbbf24', wrap: '#7f1d1d', desc: 'Max AIM + Long Target Line • Power +15%' },
    ];
    let ownedCues = JSON.parse(localStorage.getItem('pool_owned_cues') || '["classic"]');
    let equippedCueId = localStorage.getItem('pool_equipped_cue') || 'classic';
    function getEquippedCue() {
        return CUES.find((c) => c.id === equippedCueId) || CUES[0];
    }

    function syncEconomyUI() {
        localStorage.setItem('pool_coins', String(coins));
        localStorage.setItem('pool_wins', String(wins));
        localStorage.setItem('pool_losses', String(losses));
        document.getElementById('coin-balance').textContent = coins.toLocaleString();
        document.getElementById('home-coins').textContent = coins.toLocaleString();
        document.getElementById('home-username').textContent = localPlayerName;
        const usdEl = document.getElementById('home-usd');
        if (usdEl) usdEl.textContent = (coins * 0.0001).toFixed(2);
        const avatarEl = document.getElementById('home-avatar');
        const fallbackEl = document.getElementById('home-avatar-fallback');
        if (avatarEl && tgUser?.photo_url) {
            avatarEl.src = tgUser.photo_url;
            avatarEl.classList.remove('hidden');
            if (fallbackEl) fallbackEl.classList.add('hidden');
        } else if (fallbackEl) {
            const initials = localPlayerName.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '🎱';
            fallbackEl.textContent = initials;
            fallbackEl.classList.remove('hidden');
        }
        document.getElementById('profile-coins').textContent = coins.toLocaleString();
        document.getElementById('profile-name').textContent = localPlayerName.toUpperCase();
        setAvatar('profile-avatar', myPhoto, localPlayerName);
        document.getElementById('stat-wins').textContent = wins;
        document.getElementById('stat-losses').textContent = losses;
        localStorage.setItem('pool_spin_tickets', String(spinTickets));
        const spinLbl = document.getElementById('spin-tickets-label');
        const spinBtn = document.getElementById('lucky-spin-btn');
        if (spinLbl) spinLbl.textContent = `${spinTickets} Free Spin${spinTickets === 1 ? '' : 's'}`;
        if (spinBtn) spinBtn.disabled = spinTickets <= 0;
        renderCheckin();
        renderCueShop();
        renderAdsProgress();
        loadLeaderboard();
    }

    async function loadLeaderboard() {
        const list = document.getElementById('leaderboard-list');
        if (!list) return;
        try {
            const res = await fetch('/api/leaderboard');
            const data = await res.json();
            list.innerHTML = '';
            if (!data.leaderboard || data.leaderboard.length === 0) {
                list.innerHTML = '<div class="muted-tag">No match data yet.</div>';
                return;
            }
            for (const row of data.leaderboard) {
                const el = document.createElement('div');
                el.className = 'cue-item';
                const nameEl = document.createElement('div');
                nameEl.className = 'cue-name';
                nameEl.textContent = `#${row.rank} ${row.name}`;
                const statsEl = document.createElement('div');
                statsEl.className = 'cue-stats';
                statsEl.textContent = `${row.wins} Wins • ${row.coins.toLocaleString()} CR`;
                el.appendChild(nameEl);
                el.appendChild(statsEl);
                list.appendChild(el);
            }
        } catch {}
    }

    async function showAdexiumAd(onDone) {
        const modal = document.getElementById('ad-modal');
        const img = document.getElementById('ad-modal-img');
        const txt = document.getElementById('ad-modal-text');
        const link = document.getElementById('ad-modal-link');
        const closeBtn = document.getElementById('ad-modal-close');
        if (!modal) { if (onDone) onDone(); return; }

        img.classList.add('hidden');
        txt.textContent = 'Loading sponsored ad...';
        link.classList.add('hidden');
        modal.classList.remove('hidden');

        try {
            const ad = await apiPost('/api/adexium-ad', {
                telegramId: tgUser?.id || '123456789',
                firstName: tgUser?.first_name || localPlayerName,
                isPremium: Boolean(tgUser?.is_premium),
            });
            if (ad && ad.clickUrl) {
                if (ad.image) {
                    img.src = ad.image;
                    img.classList.remove('hidden');
                }
                txt.textContent = ad.text || 'Sponsored message';
                link.href = ad.clickUrl;
                link.textContent = ad.buttonText || 'OPEN';
                link.classList.remove('hidden');
            } else {
                txt.textContent = 'Sponsored break — tap Continue to claim!';
            }
        } catch {
            txt.textContent = 'Sponsored break — tap Continue to claim!';
        }

        closeBtn.onclick = () => {
            modal.classList.add('hidden');
            if (onDone) onDone();
        };
    }

    let adsToday = Number(localStorage.getItem('pool_ads_today') ?? 0);
    let adPacks = [0, 0, 0, 0, 0, 0];
    function renderAdsProgress() {
        const label = document.getElementById('ad-count-label');
        const fill = document.getElementById('ad-progress-fill');
        const grid = document.getElementById('ad-cards-grid');
        if (label) label.textContent = `${adsToday}/30`;
        if (fill) fill.style.width = `${Math.min(100, (adsToday / 30) * 100)}%`;
        if (!grid) return;
        grid.innerHTML = '';
        for (let i = 0; i < 6; i++) {
            const packDone = adPacks[i] || 0;
            const isFull = packDone >= 5;
            const card = document.createElement('div');
            card.className = 'ad-gold-card';
            card.innerHTML = `
                <div class="ad-gold-title">
                    <span>Ad Pack ${i + 1}</span>
                    <span>${packDone}/5</span>
                </div>
                <button class="ad-gold-btn" ${isFull ? 'disabled' : ''}>
                    ${isFull ? 'Completed ✓' : 'Watch (+5 CR)'}
                </button>
            `;
            card.querySelector('button').addEventListener('click', (e) => {
                if (adsToday >= 30 || isFull) return;
                const btn = e.currentTarget;
                btn.disabled = true;
                btn.textContent = 'Loading...';
                showAdexiumAd(async () => {
                    try {
                        const data = await apiPost('/api/ad-reward', { packIndex: i });
                        if (data.user) {
                            coins = data.user.coins;
                            adsToday = data.user.adsToday;
                            if (Array.isArray(data.user.adPacks)) adPacks = data.user.adPacks;
                            syncEconomyUI();
                            haptic('success');
                            if (data.bonus > 0) showToast(`30/30 Ads Completed! +5 CR +${data.bonus} CR Bonus!`);
                            else showToast('+5 CR added!');
                            return;
                        } else if (data.error) {
                            showToast(data.error);
                        }
                    } catch {
                        showToast('Network error, try again.');
                    }
                    syncEconomyUI();
                });
            });
            grid.appendChild(card);
        }
    }

    function renderCheckin() {
        const today = new Date().toDateString();
        const claimedToday = lastCheckinDate === today;
        const btn = document.getElementById('claim-checkin-btn');
        const status = document.getElementById('checkin-status');
        document.querySelectorAll('.day-box').forEach((box) => {
            const d = Number(box.dataset.day);
            box.classList.toggle('claimed', d <= checkinDay);
        });
        if (btn && status) {
            btn.disabled = claimedToday;
            btn.textContent = claimedToday ? 'Come back tomorrow' : `Claim Day ${ (checkinDay % 7) + 1 } (+${CHECKIN_REWARDS[checkinDay % 7]} 🪙)`;
            status.textContent = claimedToday ? 'Done for today' : 'Ready';
        }
    }

    function renderCueShop() {
        const list = document.getElementById('cue-shop-list');
        if (!list) return;
        list.innerHTML = '';
        for (const cue of CUES) {
            const owned = ownedCues.includes(cue.id);
            const equipped = equippedCueId === cue.id;
            const item = document.createElement('div');
            item.className = `cue-item ${equipped ? 'equipped' : ''}`;
            item.innerHTML = `
                <div>
                    <div class="cue-name">${cue.name}</div>
                    <div class="cue-stats">${cue.desc}</div>
                </div>
                <button class="action-btn" ${equipped ? 'disabled' : ''}>
                    ${equipped ? 'Equipped ✓' : owned ? 'Equip' : `${cue.price} 🪙`}
                </button>
            `;
            item.querySelector('button').addEventListener('click', async () => {
                if (!owned && coins < cue.price) {
                    return showToast(`Not enough CR! Need ${cue.price} CR.`);
                }
                try {
                    const data = await apiPost('/api/buy-cue', { cueId: cue.id });
                    if (data.user) {
                        coins = data.user.coins;
                        ownedCues = data.user.ownedCues;
                        equippedCueId = data.user.equippedCue;
                        localStorage.setItem('pool_owned_cues', JSON.stringify(ownedCues));
                        localStorage.setItem('pool_equipped_cue', equippedCueId);
                        haptic('success');
                        syncEconomyUI();
                        showToast(owned ? `Equipped ${cue.name}!` : `Purchased ${cue.name}!`);
                    }
                } catch {}
            });
            list.appendChild(item);
        }
    }

    document.getElementById('home-play-btn')?.addEventListener('click', () => switchTab('game'));
    document.getElementById('home-invite-btn')?.addEventListener('click', () => switchTab('invite'));

    // Free Lucky Spin (server-authoritative /api/spin + Adexium Ad)
    let wheelAngle = 0;
    document.getElementById('lucky-spin-btn')?.addEventListener('click', (e) => {
        if (spinTickets <= 0) return showToast('Win a match to earn a Free Spin!');
        const btn = e.currentTarget;
        const resultEl = document.getElementById('spin-result');
        const wheel = document.getElementById('spin-wheel');
        btn.disabled = true;

        showAdexiumAd(async () => {
            if (resultEl) resultEl.textContent = 'Spinning... 🎡';
            try {
                const data = await apiPost('/api/spin');
                if (!data.user) {
                    btn.disabled = spinTickets <= 0;
                    return showToast(data.error || 'Spin failed');
                }
                const segIdx = data.segIdx ?? 0;
                const prize = data.prize ?? 0;
                const targetStop = 360 - (segIdx * 72 + 36);
                const currentMod = wheelAngle % 360;
                wheelAngle += 1440 + ((targetStop - currentMod + 360) % 360);
                if (wheel) wheel.style.transform = `rotate(${wheelAngle}deg)`;

                setTimeout(() => {
                    coins = data.user.coins;
                    spinTickets = data.user.spinTickets;
                    syncEconomyUI();
                    if (resultEl) resultEl.textContent = prize === 0 ? '0 CR — Better luck next time!' : `🎉 You won +${prize} CR!`;
                    haptic(prize >= 50 ? 'success' : 'light');
                }, 3300);
            } catch {
                btn.disabled = spinTickets <= 0;
            }
        });
    });
    document.getElementById('claim-checkin-btn')?.addEventListener('click', () => {
        showAdexiumAd(async () => {
            try {
                const data = await apiPost('/api/checkin');
                if (data.user) {
                    coins = data.user.coins;
                    checkinDay = data.user.checkinDay;
                    lastCheckinDate = data.user.lastCheckinDate;
                    haptic('success');
                    syncEconomyUI();
                    showToast(`Daily Check-in: +${data.reward} CR!`);
                } else if (data.error) {
                    showToast(data.error);
                }
            } catch {}
        });
    });

    function switchTab(tabName) {
        if (tabName !== 'game' && !lobbyStatus.classList.contains('hidden')) {
            if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'cancel_search' }));
            }
            playBtn.classList.remove('hidden');
            lobbyStatus.classList.add('hidden');
            cancelBtn.classList.add('hidden');
        }
        navBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
        tabViews.forEach((v) => v.classList.toggle('active', v.id === `tab-${tabName}`));
    }

    navBtns.forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

    document.querySelectorAll('.stake-card').forEach((card) => {
        card.addEventListener('click', () => {
            stakeSelect.value = card.dataset.stake;
            switchTab('game');
        });
    });

    document.getElementById('copy-ref-btn').addEventListener('click', () => {
        const input = document.getElementById('ref-link');
        input.select();
        navigator.clipboard?.writeText(input.value);
        showToast('Referral link copied!');
    });

    async function apiPost(endpoint, payload = {}) {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-telegram-init-data': tg?.initData || '',
            },
            body: JSON.stringify({
                userId: tgUser?.id || 'local_dev',
                name: localPlayerName,
                ...payload,
            }),
        });
        return res.json();
    }

    // Sync user state from server database (db.json)
    async function syncFromServer() {
        try {
            const data = await apiPost('/api/auth');
            if (data.user && !isDevMode) {
                coins = data.user.coins ?? coins;
                wins = data.user.wins ?? wins;
                losses = data.user.losses ?? losses;
                spinTickets = data.user.spinTickets ?? spinTickets;
                adsToday = data.user.adsToday ?? adsToday;
                if (Array.isArray(data.user.adPacks)) adPacks = data.user.adPacks;
                checkinDay = data.user.checkinDay ?? checkinDay;
                lastCheckinDate = data.user.lastCheckinDate ?? lastCheckinDate;
                if (Array.isArray(data.user.ownedCues)) ownedCues = data.user.ownedCues;
                if (data.user.equippedCue) equippedCueId = data.user.equippedCue;
                syncEconomyUI();
            }
        } catch {}
    }

    syncEconomyUI();
    syncFromServer();

    const p1Card = document.getElementById('p1-card');
    const p2Card = document.getElementById('p2-card');
    const p1NameEl = document.getElementById('p1-name');
    const p2NameEl = document.getElementById('p2-name');
    const p1GroupEl = document.getElementById('p1-group');
    const p2GroupEl = document.getElementById('p2-group');
    const p2AvatarEl = document.getElementById('p2-avatar');
    const turnIndicator = document.getElementById('turn-indicator');
    const pocketedListEl = document.getElementById('pocketed-list');
    const spinControl = document.getElementById('spin-control');
    const spinDot = document.getElementById('spin-dot');

    // Web Audio API Sound Effects
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    let audioCtx = null;
    function playSound(type, intensity = 1) {
        try {
            if (!audioCtx && AudioCtx) audioCtx = new AudioCtx();
            if (!audioCtx) return;
            if (audioCtx.state === 'suspended') audioCtx.resume();
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            const now = audioCtx.currentTime;
            if (type === 'hit') {
                // Crisp phenolic-resin "kletok!" click using short filtered noise + high resonant snap
                const bufSize = Math.floor(audioCtx.sampleRate * 0.022);
                const buf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
                const data = buf.getChannelData(0);
                for (let i = 0; i < bufSize; i++) {
                    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.18));
                }
                const noise = audioCtx.createBufferSource();
                noise.buffer = buf;

                const filter = audioCtx.createBiquadFilter();
                filter.type = 'bandpass';
                filter.frequency.setValueAtTime(2100, now);
                filter.Q.setValueAtTime(3.5, now);

                noise.connect(filter);
                filter.connect(gain);
                gain.gain.setValueAtTime(Math.min(0.75, 0.35 * intensity), now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
                noise.start(now);
            } else if (type === 'cushion') {
                osc.type = 'sine';
                osc.frequency.setValueAtTime(180, now);
                osc.frequency.exponentialRampToValueAtTime(75, now + 0.06);
                gain.gain.setValueAtTime(0.12, now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
                osc.start(now);
                osc.stop(now + 0.065);
            } else if (type === 'pocket') {
                osc.type = 'sine';
                osc.frequency.setValueAtTime(260, now);
                osc.frequency.exponentialRampToValueAtTime(95, now + 0.14);
                gain.gain.setValueAtTime(0.22, now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
                osc.start(now);
                osc.stop(now + 0.15);
            }
        } catch {}
    }

    canvas.width = LOGICAL_W;
    canvas.height = LOGICAL_H;

    // Game State
    let ws = null;
    let balls = [];
    let isBotMatch = false;
    let myIndex = 0;
    let currentTurn = 0; // 0 or 1
    let playerGroups = [null, null]; // 'solids' | 'stripes' | null
    let isMoving = false;
    let ballInHand = false;
    let isBreakShot = false;
    let gameOver = false;
    let aimAngle = -Math.PI / 2;
    let botAimAngle = null;
    let isDraggingCue = false;
    let isDraggingBall = false;
    let searchCountdownTimer = null;
    let spinX = 0; // -1 (left) to +1 (right)
    let spinY = 0; // -1 (topspin/follow) to +1 (backspin/draw)
    let activeSpin = { x: 0, y: 0, angle: 0 };

    // Turn tracking
    let turnPocketed = [];
    let firstHitBallId = null;

    let turnTimer = null;
    let turnTimeLeft = 25;
    let consecutiveTimeouts = [0, 0];
    let botThinkTimer = null;
    let botSweepTimer = null;
    let botShootTimer = null;

    function clearBotTimers() {
        clearTimeout(botThinkTimer);
        clearInterval(botSweepTimer);
        clearTimeout(botShootTimer);
        botThinkTimer = null;
        botSweepTimer = null;
        botShootTimer = null;
        botAimAngle = null;
    }

    function stopTurnTimer() {
        clearInterval(turnTimer);
        turnTimer = null;
    }

    function startTurnTimer() {
        stopTurnTimer();
        if (gameOver || isMoving) return;
        turnTimeLeft = 25;
        updateTurnLabel();
        turnTimer = setInterval(() => {
            if (gameOver || isMoving) {
                stopTurnTimer();
                return;
            }
            turnTimeLeft--;
            updateTurnLabel();
            if (turnTimeLeft <= 0) {
                stopTurnTimer();
                // Time Foul!
                consecutiveTimeouts[currentTurn] = (consecutiveTimeouts[currentTurn] || 0) + 1;
                if (consecutiveTimeouts[currentTurn] >= 3) {
                    endGame(1 - currentTurn, '3 consecutive timeouts!');
                    return;
                }
                currentTurn = 1 - currentTurn;
                ballInHand = true;
                showToast('TIME OUT (FOUL)! Ball-in-Hand.');
                haptic('error');
                updateHUD();
                startTurnTimer();
                if (isBotMatch && currentTurn !== myIndex && !gameOver) {
                    botThinkTimer = setTimeout(runBotTurn, 900);
                }
            }
        }, 1000);
    }

    function updateTurnLabel() {
        const isMyTurn = currentTurn === myIndex && !gameOver;
        turnIndicator.textContent = gameOver
            ? 'ENDED'
            : isMyTurn
                ? `YOUR TURN (${turnTimeLeft}s)`
                : isBotMatch
                    ? `PRO BOT (${turnTimeLeft}s)`
                    : `OPPONENT (${turnTimeLeft}s)`;
    }

    // Manual Chat (max 30 chars)
    const chatBubble = document.getElementById('chat-bubble');
    const chatInput = document.getElementById('chat-input');
    const chatSendBtn = document.getElementById('chat-send-btn');

    function showChatBubble(senderName, text) {
        if (!chatBubble) return;
        chatBubble.textContent = `${senderName}: ${text}`;
        chatBubble.classList.remove('hidden');
        clearTimeout(chatBubble._timer);
        chatBubble._timer = setTimeout(() => chatBubble.classList.add('hidden'), 2600);
    }

    function sendManualChat() {
        if (!chatInput) return;
        const text = chatInput.value.trim().slice(0, 30);
        if (!text) return;
        chatInput.value = '';
        showChatBubble('You', text);
        if (!isBotMatch && ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'emote', text }));
        }
    }

    chatSendBtn?.addEventListener('click', sendManualChat);
    chatInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') sendManualChat();
    });

    document.getElementById('exit-game-btn')?.addEventListener('click', () => {
        stopTurnTimer();
        clearBotTimers();
        if (!gameOver) {
            losses += 1;
            syncEconomyUI();
        }
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'leave_match' }));
        }
        gameOver = true;
        gameArena.classList.add('hidden');
        gameLobby.classList.remove('hidden');
        topBar.classList.remove('hidden');
        bottomNav.classList.remove('hidden');
        playBtn.classList.remove('hidden');
        lobbyStatus.classList.add('hidden');
        cancelBtn.classList.add('hidden');
    });
    function showToast(msg, duration = 2200) {
        if (!toastEl) return;
        toastEl.textContent = msg;
        toastEl.classList.remove('hidden');
        clearTimeout(toastEl._timer);
        toastEl._timer = setTimeout(() => toastEl.classList.add('hidden'), duration);
    }

    function initRack() {
        balls = [];
        // Cue ball at bottom
        balls.push({
            id: 0,
            x: LOGICAL_W / 2,
            y: LOGICAL_H * 0.75,
            vx: 0,
            vy: 0,
            rollX: 0,
            rollY: 0,
            active: true,
        });

        // Standard 8-ball triangle rack at top (pointing down toward cue ball)
        const startX = LOGICAL_W / 2;
        const startY = LOGICAL_H * 0.28;
        const dx = BALL_R * 2.04;
        const dy = BALL_R * 1.76;

        const order = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
        let idx = 0;
        for (let row = 0; row < 5; row++) {
            for (let col = 0; col <= row; col++) {
                const id = order[idx++];
                balls.push({
                    id,
                    x: startX + (col - row / 2) * dx,
                    y: startY - row * dy,
                    vx: 0,
                    vy: 0,
                    rollX: (Math.random() - 0.5) * 2,
                    rollY: (Math.random() - 0.5) * 2,
                    active: true,
                });
            }
        }
    }

    function updateHUD() {
        const isMyTurn = currentTurn === myIndex && !gameOver;
        p1Card.classList.toggle('active', currentTurn === myIndex);
        p2Card.classList.toggle('active', currentTurn !== myIndex);

        const myGroup = playerGroups[myIndex];
        const oppGroup = playerGroups[1 - myIndex];
        p1GroupEl.textContent = myGroup ? (myGroup === 'solids' ? '● Solids (1-7)' : '◐ Stripes (9-15)') : 'Open Table';
        p2GroupEl.textContent = oppGroup ? (oppGroup === 'solids' ? '● Solids (1-7)' : '◐ Stripes (9-15)') : 'Open Table';

        updateTurnLabel();

        const canAct = isMyTurn && !isMoving;
        powerSlider.disabled = !canAct;
        shootBtn.disabled = !canAct;
        ballInHandBanner.classList.toggle('hidden', !(isMyTurn && ballInHand && !isMoving));
        renderPocketedBalls();
    }

    function renderPocketedBalls() {
        if (!pocketedListEl) return;
        const pocketed = balls.filter((b) => !b.active && b.id !== 0).sort((a, b) => a.id - b.id);
        pocketedListEl.innerHTML = '';
        for (const b of pocketed) {
            const el = document.createElement('span');
            el.className = 'mini-ball';
            el.textContent = b.id;
            if (b.id >= 9) {
                el.style.background = `linear-gradient(180deg, #fff 25%, ${BALL_COLORS[b.id]} 25%, ${BALL_COLORS[b.id]} 75%, #fff 75%)`;
            } else {
                el.style.background = BALL_COLORS[b.id];
                if (b.id === 8 || b.id === 2 || b.id === 4 || b.id === 7) el.style.color = '#fff';
            }
            pocketedListEl.appendChild(el);
        }
    }

    function connectWS() {
        const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${proto}//${location.host}`);

        ws.onmessage = (event) => {
            const msg = JSON.parse(event.data);

            if (msg.type === 'searching') {
                statusText.textContent = `Finding opponent (Stake ${msg.stake} 🪙)...`;
            } else if (msg.type === 'match_found') {
                gameLobby.classList.add('hidden');
                gameArena.classList.remove('hidden');
                topBar.classList.add('hidden');
                bottomNav.classList.add('hidden');
                gameoverOverlay.classList.add('hidden');

                isBotMatch = Boolean(msg.isBotMatch);
                myIndex = msg.playerIndex;
                currentStake = msg.stake || 25;
                currentPrize = currentStake * 2;
                consecutiveTimeouts = [0, 0];
                if (!isBotMatch) {
                    coins -= currentStake;
                    syncEconomyUI();
                }

                currentTurn = 0;
                playerGroups = [null, null];
                isBreakShot = true;
                ballInHand = (myIndex === 0);
                gameOver = false;
                isMoving = false;

                p1NameEl.textContent = localPlayerName;
                p2NameEl.textContent = msg.opponent.name;
                setAvatar('p1-avatar', myPhoto, localPlayerName);
                setAvatar('p2-avatar', msg.opponent.isBot ? '' : msg.opponent.photo, msg.opponent.name, msg.opponent.isBot ? '🤖' : '');

                initRack();
                updateHUD();
                startTurnTimer();
                showToast(
                    isBotMatch
                        ? `Practice vs ${msg.opponent.name}`
                        : `Matched with ${msg.opponent.name}! Prize: ${currentPrize} CR`
                );
            } else if (msg.type === 'emote') {
                showChatBubble(p2NameEl.textContent, msg.text);
            } else if (msg.type === 'opponent_shot') {
                executeShot(msg.angle, msg.power, false, msg.spin || { x: 0, y: 0 }, msg.powerMult || 1.0);
            } else if (msg.type === 'opponent_ball_in_hand') {
                const cue = balls.find((b) => b.id === 0);
                if (cue) {
                    cue.x = msg.x;
                    cue.y = msg.y;
                    cue.active = true;
                }
            } else if (msg.type === 'opponent_disconnected') {
                endGame(myIndex, 'Lawan terputus dari permainan.');
            }
        };

        ws.onclose = () => {
            if (!gameOver) {
                showToast('Connection lost.');
            }
        };
    }

    function startMatchmaking() {
        const stake = selectedStake || 25;
        if (coins < stake) {
            showToast(`Not enough CR! Need ${stake} CR.`);
            switchTab('task');
            return;
        }
        if (!ws || ws.readyState !== WebSocket.OPEN) {
            connectWS();
            ws.addEventListener('open', () => {
                ws.send(JSON.stringify({ type: 'find_match', stake, initData: (tg && tg.initData) || '', player: { id: tgUser?.id || 'local_dev', name: localPlayerName, photo: myPhoto } }));
            }, { once: true });
        } else {
            ws.send(JSON.stringify({ type: 'find_match', stake, initData: (tg && tg.initData) || '', player: { id: tgUser?.id || 'local_dev', name: localPlayerName, photo: myPhoto } }));
        }

        playBtn.classList.add('hidden');
        lobbyStatus.classList.remove('hidden');
        cancelBtn.classList.remove('hidden');
        statusText.textContent = 'Mencari lawan online...';
    }

    playBtn.addEventListener('click', startMatchmaking);
    cancelBtn.addEventListener('click', () => {
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'cancel_search' }));
        }
        playBtn.classList.remove('hidden');
        lobbyStatus.classList.add('hidden');
        cancelBtn.classList.add('hidden');
    });

    rematchBtn.addEventListener('click', () => {
        showAdexiumAd(() => {
            gameoverOverlay.classList.add('hidden');
            gameArena.classList.add('hidden');
            gameLobby.classList.remove('hidden');
            topBar.classList.remove('hidden');
            bottomNav.classList.remove('hidden');
            playBtn.classList.remove('hidden');
            lobbyStatus.classList.add('hidden');
            cancelBtn.classList.add('hidden');
        });
    });

    function executeShot(angle, power, broadcast = true, remoteSpin = null, remotePowerMult = null) {
        const cue = balls.find((b) => b.id === 0);
        if (!cue || !cue.active || isMoving || gameOver) return;

        consecutiveTimeouts[currentTurn] = 0;
        const equipped = getEquippedCue();
        const pMult = remotePowerMult !== null ? remotePowerMult : equipped.powerMult;
        const speed = ((power / 100) * 18 + 2.5) * pMult;
        cue.vx = Math.cos(angle) * speed;
        cue.vy = Math.sin(angle) * speed;

        const usedSpin = remoteSpin || { x: spinX, y: spinY };
        activeSpin = { x: usedSpin.x, y: usedSpin.y, angle };

        isMoving = true;
        stopTurnTimer();
        ballInHand = false;
        isBreakShot = false;
        turnPocketed = [];
        firstHitBallId = null;

        haptic('medium');
        playSound('hit', 1.5);

        if (broadcast && !isBotMatch && ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'shot', angle, power, spin: usedSpin, powerMult: pMult }));
        }
        updateHUD();
    }

    // Spin Control Widget
    function updateSpinFromEvent(e) {
        const rect = spinControl.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        const maxR = rect.width / 2 - 5;
        let dx = clientX - cx;
        let dy = clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
            dx = (dx / dist) * maxR;
            dy = (dy / dist) * maxR;
        }
        spinX = dx / maxR;
        spinY = dy / maxR;
        spinDot.style.left = `${50 + spinX * 36}%`;
        spinDot.style.top = `${50 + spinY * 36}%`;
    }

    let isDraggingSpin = false;
    spinControl.addEventListener('mousedown', (e) => { isDraggingSpin = true; updateSpinFromEvent(e); });
    window.addEventListener('mousemove', (e) => { if (isDraggingSpin) updateSpinFromEvent(e); });
    window.addEventListener('mouseup', () => { isDraggingSpin = false; });
    spinControl.addEventListener('touchstart', (e) => { isDraggingSpin = true; updateSpinFromEvent(e); }, { passive: false });
    window.addEventListener('touchmove', (e) => { if (isDraggingSpin) updateSpinFromEvent(e); }, { passive: false });
    window.addEventListener('touchend', () => { isDraggingSpin = false; });
    spinControl.addEventListener('dblclick', () => {
        spinX = 0; spinY = 0;
        spinDot.style.left = '50%'; spinDot.style.top = '50%';
    });

    shootBtn.addEventListener('click', () => {
        if (currentTurn !== myIndex || isMoving || gameOver) return;
        executeShot(aimAngle, Number(powerSlider.value), true);
    });

    // Pointer / Touch Aiming & Ball-in-Hand
    function getCanvasCoords(e) {
        const rect = canvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return {
            x: ((clientX - rect.left) / rect.width) * LOGICAL_W,
            y: ((clientY - rect.top) / rect.height) * LOGICAL_H,
        };
    }

    function handlePointerDown(e) {
        if (currentTurn !== myIndex || isMoving || gameOver) return;
        const pos = getCanvasCoords(e);
        const cue = balls.find((b) => b.id === 0);
        if (!cue) return;

        if (ballInHand && Math.hypot(pos.x - cue.x, pos.y - cue.y) < BALL_R * 3.8) {
            moveCueBall(pos.x, pos.y);
            isDraggingBall = true;
            return;
        }

        aimAngle = Math.atan2(pos.y - cue.y, pos.x - cue.x);
        isDraggingCue = true;
    }

    function handlePointerMove(e) {
        if (currentTurn !== myIndex || isMoving || gameOver) return;
        const pos = getCanvasCoords(e);

        if (isDraggingBall) {
            moveCueBall(pos.x, pos.y);
            return;
        }

        if (isDraggingCue) {
            const cue = balls.find((b) => b.id === 0);
            if (cue) {
                aimAngle = Math.atan2(pos.y - cue.y, pos.x - cue.x);
            }
        }
    }

    function handlePointerUp() {
        if (isDraggingBall) {
            if (!isBotMatch && ws && ws.readyState === WebSocket.OPEN) {
                const cue = balls.find((b) => b.id === 0);
                if (cue) ws.send(JSON.stringify({ type: 'ball_in_hand', x: cue.x, y: cue.y }));
            }
        }
        isDraggingBall = false;
        isDraggingCue = false;
    }

    function moveCueBall(x, y) {
        const cue = balls.find((b) => b.id === 0);
        if (!cue) return;
        const clampedX = Math.max(TABLE_BOUNDS.left + BALL_R, Math.min(TABLE_BOUNDS.right - BALL_R, x));
        const minY = isBreakShot ? LOGICAL_H * 0.75 : TABLE_BOUNDS.top + BALL_R;
        const clampedY = Math.max(minY, Math.min(TABLE_BOUNDS.bottom - BALL_R, y));

        const overlaps = balls.some(
            (b) => b.active && b.id !== 0 && Math.hypot(b.x - clampedX, b.y - clampedY) < BALL_R * 2.05
        );
        if (!overlaps) {
            cue.x = clampedX;
            cue.y = clampedY;
            cue.active = true;
        }
    }

    canvas.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('mousemove', handlePointerMove);
    window.addEventListener('mouseup', handlePointerUp);

    canvas.addEventListener('touchstart', handlePointerDown, { passive: false });
    window.addEventListener('touchmove', handlePointerMove, { passive: false });
    window.addEventListener('touchend', handlePointerUp);

    // Physics Step with sub-stepping
    function stepPhysics() {
        if (!isMoving) return;

        const SUBSTEPS = 4;
        for (let s = 0; s < SUBSTEPS; s++) {
            for (const b of balls) {
                if (!b.active) continue;
                const stepVx = b.vx / SUBSTEPS;
                const stepVy = b.vy / SUBSTEPS;
                b.x += stepVx;
                b.y += stepVy;
                b.rollX = (b.rollX || 0) + stepVx / BALL_R;
                b.rollY = (b.rollY || 0) + stepVy / BALL_R;

                // Cushion collisions
                if (b.x - BALL_R < TABLE_BOUNDS.left) {
                    b.x = TABLE_BOUNDS.left + BALL_R;
                    b.vx = Math.abs(b.vx) * 0.88;
                    if (b.id === 0 && Math.abs(activeSpin.x) > 0.05) {
                        b.vy += activeSpin.x * 1.4;
                        activeSpin.x *= 0.4;
                    }
                    playSound('cushion');
                } else if (b.x + BALL_R > TABLE_BOUNDS.right) {
                    b.x = TABLE_BOUNDS.right - BALL_R;
                    b.vx = -Math.abs(b.vx) * 0.88;
                    if (b.id === 0 && Math.abs(activeSpin.x) > 0.05) {
                        b.vy -= activeSpin.x * 1.4;
                        activeSpin.x *= 0.4;
                    }
                    playSound('cushion');
                }

                if (b.y - BALL_R < TABLE_BOUNDS.top) {
                    b.y = TABLE_BOUNDS.top + BALL_R;
                    b.vy = Math.abs(b.vy) * 0.88;
                    if (b.id === 0 && Math.abs(activeSpin.x) > 0.05) {
                        b.vx -= activeSpin.x * 1.4;
                        activeSpin.x *= 0.4;
                    }
                    playSound('cushion');
                } else if (b.y + BALL_R > TABLE_BOUNDS.bottom) {
                    b.y = TABLE_BOUNDS.bottom - BALL_R;
                    b.vy = -Math.abs(b.vy) * 0.88;
                    if (b.id === 0 && Math.abs(activeSpin.x) > 0.05) {
                        b.vx += activeSpin.x * 1.4;
                        activeSpin.x *= 0.4;
                    }
                    playSound('cushion');
                }

                // Pocket check
                for (const p of POCKETS) {
                    if (Math.hypot(b.x - p.x, b.y - p.y) < POCKET_R) {
                        b.active = false;
                        b.vx = 0;
                        b.vy = 0;
                        turnPocketed.push(b.id);
                        haptic('light');
                        playSound('pocket');
                        break;
                    }
                }
            }

            // Ball-to-ball elastic collisions
            for (let i = 0; i < balls.length; i++) {
                const a = balls[i];
                if (!a.active) continue;
                for (let j = i + 1; j < balls.length; j++) {
                    const b = balls[j];
                    if (!b.active) continue;
                    const dx = b.x - a.x;
                    const dy = b.y - a.y;
                    const dist = Math.hypot(dx, dy);
                    if (dist < BALL_R * 2 && dist > 0.0001) {
                        if (firstHitBallId === null && (a.id === 0 || b.id === 0)) {
                            firstHitBallId = a.id === 0 ? b.id : a.id;
                        }

                        const nx = dx / dist;
                        const ny = dy / dist;
                        const overlap = BALL_R * 2 - dist;
                        a.x -= nx * (overlap / 2);
                        a.y -= ny * (overlap / 2);
                        b.x += nx * (overlap / 2);
                        b.y += ny * (overlap / 2);

                        const dvx = a.vx - b.vx;
                        const dvy = a.vy - b.vy;
                        const dot = dvx * nx + dvy * ny;
                        if (dot > 0) {
                            a.vx -= dot * nx * 0.96;
                            a.vy -= dot * ny * 0.96;
                            b.vx += dot * nx * 0.96;
                            b.vy += dot * ny * 0.96;
                            playSound('hit', Math.min(2, dot / 6));

                            // Apply topspin (follow) / backspin (draw) on cue ball's first impact
                            if ((a.id === 0 || b.id === 0) && Math.abs(activeSpin.y) > 0.05) {
                                const cueObj = a.id === 0 ? a : b;
                                const followForce = -activeSpin.y * dot * 0.48;
                                cueObj.vx += Math.cos(activeSpin.angle) * followForce;
                                cueObj.vy += Math.sin(activeSpin.angle) * followForce;
                                activeSpin.y = 0;
                            }
                        }
                    }
                }
            }
        }

        // Apply friction & check if all stopped
        let anyMoving = false;
        for (const b of balls) {
            if (!b.active) continue;
            b.vx *= FRICTION;
            b.vy *= FRICTION;
            if (Math.hypot(b.vx, b.vy) < STOP_SPEED) {
                b.vx = 0;
                b.vy = 0;
            } else {
                anyMoving = true;
            }
        }

        if (!anyMoving) {
            isMoving = false;
            evaluateTurn();
        }
    }

    function evaluateTurn() {
        const scratch = turnPocketed.includes(0);
        const eightPocketed = turnPocketed.includes(8);
        const myGroup = playerGroups[currentTurn];

        // Check 8-ball pocketed
        if (eightPocketed) {
            const remainingGroup = balls.filter(
                (b) =>
                    b.active &&
                    b.id !== 0 &&
                    b.id !== 8 &&
                    (myGroup === 'solids' ? b.id <= 7 : b.id >= 9)
            );
            if (!myGroup || remainingGroup.length > 0 || scratch) {
                endGame(1 - currentTurn, 'Bola 8 masuk sebelum waktunya / foul!');
            } else {
                endGame(currentTurn, 'Bola 8 masuk dengan sah!');
            }
            return;
        }

        // Check foul
        let foulReason = '';
        let foul = false;
        if (scratch) {
            foul = true;
            foulReason = 'Scratch';
        } else if (firstHitBallId === null) {
            foul = true;
            foulReason = 'No ball hit';
        } else if (myGroup) {
            const remainingGroup = balls.filter(
                (b) => b.active && (myGroup === 'solids' ? b.id >= 1 && b.id <= 7 : b.id >= 9 && b.id <= 15)
            );
            if (remainingGroup.length > 0) {
                const hitCorrect =
                    myGroup === 'solids'
                        ? firstHitBallId >= 1 && firstHitBallId <= 7
                        : firstHitBallId >= 9 && firstHitBallId <= 15;
                if (!hitCorrect) {
                    foul = true;
                    foulReason = 'Wrong ball hit first';
                }
            } else if (firstHitBallId !== 8) {
                foul = true;
                foulReason = 'Must hit 8-ball';
            }
        }

        // Respawn cue ball if scratched
        if (scratch) {
            const cue = balls.find((b) => b.id === 0);
            if (cue) {
                cue.active = true;
                cue.vx = 0;
                cue.vy = 0;
                cue.x = LOGICAL_W * 0.25;
                cue.y = LOGICAL_H / 2;
            }
        }

        // Assign groups if open table and legal ball pocketed
        const legalPocketed = turnPocketed.filter((id) => id !== 0 && id !== 8);

        if (!foul && !playerGroups[0] && legalPocketed.length > 0) {
            const firstId = legalPocketed[0];
            const group = firstId <= 7 ? 'solids' : 'stripes';
            playerGroups[currentTurn] = group;
            playerGroups[1 - currentTurn] = group === 'solids' ? 'stripes' : 'solids';
            showToast(
                `${currentTurn === myIndex ? 'Kamu' : 'Lawan'} mendapat ${group === 'solids' ? 'Solids' : 'Stripes'}!`
            );
        }

        if (foul) {
            currentTurn = 1 - currentTurn;
            ballInHand = true;
            showToast(`FOUL (${foulReason})! Ball-in-Hand.`);
            haptic('error');
        } else {
            const keptTurn = legalPocketed.some((id) => {
                const g = playerGroups[currentTurn];
                if (!g) return true;
                return g === 'solids' ? id <= 7 : id >= 9;
            });
            if (!keptTurn) {
                currentTurn = 1 - currentTurn;
            }
        }

        updateHUD();
        startTurnTimer();

        // Trigger Pro Bot turn if it's bot's turn
        if (isBotMatch && currentTurn !== myIndex && !gameOver) {
            const thinkDelay = 800 + Math.floor(Math.random() * 900);
            botThinkTimer = setTimeout(runBotTurn, thinkDelay);
        }
    }

    function runBotTurn() {
        if (gameOver || currentTurn === myIndex || isMoving) return;

        const botGroup = playerGroups[1 - myIndex];
        if (ballInHand) {
            const pos = window.ProBot.chooseBallInHand(balls, POCKETS, botGroup, TABLE_BOUNDS, BALL_R);
            const cue = balls.find((b) => b.id === 0);
            if (cue) {
                cue.x = pos.x;
                cue.y = pos.y;
                cue.active = true;
            }
            ballInHand = false;
        }

        const shot = window.ProBot.chooseShot(balls, POCKETS, botGroup, BALL_R, TABLE_BOUNDS, isBreakShot);
        // Smoothly sweep bot's cue stick toward target angle like a real player aiming
        const startAngle = botAimAngle !== null ? botAimAngle : -Math.PI / 2;
        let diff = shot.angle - startAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;

        const sweepSteps = 18;
        let step = 0;
        clearBotTimers();
        botSweepTimer = setInterval(() => {
            if (gameOver || currentTurn === myIndex || isMoving) {
                clearBotTimers();
                return;
            }
            step++;
            botAimAngle = startAngle + diff * (step / sweepSteps);
            if (step >= sweepSteps) {
                clearInterval(botSweepTimer);
                botSweepTimer = null;
                botShootTimer = setTimeout(() => {
                    botAimAngle = null;
                    if (!gameOver && currentTurn !== myIndex && !isMoving) {
                        executeShot(shot.angle, shot.power, false, { x: 0, y: 0 }, 1.0);
                    }
                }, 280);
            }
        }, 30);
    }

    function endGame(winnerIndex, reason) {
        if (gameOver) return;
        gameOver = true;
        isMoving = false;
        stopTurnTimer();
        clearBotTimers();
        if (!isBotMatch && ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'match_end' }));
        }
        updateHUD();

        const iWon = winnerIndex === myIndex;
        const winReward = isBotMatch ? 25 : currentPrize;
        apiPost('/api/match-result', { won: iWon, isBotMatch, stake: currentStake }).then((data) => {
            if (data && data.user) {
                coins = data.user.coins;
                wins = data.user.wins;
                losses = data.user.losses;
                spinTickets = data.user.spinTickets;
                syncEconomyUI();
            }
        }).catch(() => {});

        document.getElementById('gameover-icon').textContent = iWon ? '🏆' : '💀';
        document.getElementById('gameover-title').textContent = iWon ? `You Win +${winReward} 🪙!` : 'You Lose!';
        document.getElementById('gameover-reason').textContent = reason;
        gameoverOverlay.classList.remove('hidden');
        haptic(iWon ? 'success' : 'error');
    }

    // Rendering
    function drawTable() {
        // Wood rail with rich gradient
        const railGrad = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
        railGrad.addColorStop(0, '#5c2e14');
        railGrad.addColorStop(0.5, '#3e1e0c');
        railGrad.addColorStop(1, '#2b1306');
        ctx.fillStyle = railGrad;
        ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

        // Inner cushion shadow border
        ctx.fillStyle = '#094728';
        ctx.fillRect(CUSHION - 5, CUSHION - 5, LOGICAL_W - (CUSHION - 5) * 2, LOGICAL_H - (CUSHION - 5) * 2);

        // Felt with subtle spotlight radial gradient
        const feltGrad = ctx.createRadialGradient(
            LOGICAL_W / 2, LOGICAL_H / 2, 40,
            LOGICAL_W / 2, LOGICAL_H / 2, LOGICAL_W * 0.58
        );
        feltGrad.addColorStop(0, '#14854d');
        feltGrad.addColorStop(1, '#0b522f');
        ctx.fillStyle = feltGrad;
        ctx.fillRect(CUSHION, CUSHION, LOGICAL_W - CUSHION * 2, LOGICAL_H - CUSHION * 2);

        // Diamond sights on left & right rails
        ctx.fillStyle = '#e5c158';
        for (let i = 1; i <= 7; i++) {
            if (i === 4) continue;
            const y = CUSHION + ((LOGICAL_H - CUSHION * 2) * i) / 8;
            ctx.beginPath();
            ctx.arc(CUSHION / 2, y, 2.5, 0, Math.PI * 2);
            ctx.arc(LOGICAL_W - CUSHION / 2, y, 2.5, 0, Math.PI * 2);
            ctx.fill();
        }

        // Head string (bottom) & foot spot (top)
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(CUSHION, LOGICAL_H * 0.75);
        ctx.lineTo(LOGICAL_W - CUSHION, LOGICAL_H * 0.75);
        ctx.stroke();

        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        ctx.arc(LOGICAL_W / 2, LOGICAL_H * 0.28, 3, 0, Math.PI * 2);
        ctx.fill();

        // Pockets with leather rim & deep shadow
        for (const p of POCKETS) {
            ctx.fillStyle = '#1f1209';
            ctx.beginPath();
            ctx.arc(p.x, p.y, POCKET_R + 3, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#050706';
            ctx.beginPath();
            ctx.arc(p.x, p.y, POCKET_R, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    function drawBalls() {
        for (const b of balls) {
            if (!b.active) continue;

            // Soft drop shadow
            ctx.fillStyle = 'rgba(0,0,0,0.42)';
            ctx.beginPath();
            ctx.arc(b.x + 2.5, b.y + 3.5, BALL_R, 0, Math.PI * 2);
            ctx.fill();

            // Base circle
            ctx.fillStyle = b.id >= 9 ? '#f8fafc' : BALL_COLORS[b.id];
            ctx.beginPath();
            ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
            ctx.fill();

            // Stripe band for 9-15 (shifts with roll)
            if (b.id >= 9) {
                ctx.save();
                ctx.beginPath();
                ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
                ctx.clip();
                const stripeShift = Math.sin(b.rollY || 0) * (BALL_R * 0.45);
                ctx.fillStyle = BALL_COLORS[b.id];
                ctx.fillRect(b.x - BALL_R, b.y - BALL_R * 0.52 + stripeShift, BALL_R * 2, BALL_R * 1.04);
                ctx.restore();
            }

            // 3D spherical shading
            const shade = ctx.createRadialGradient(
                b.x - BALL_R * 0.35, b.y - BALL_R * 0.35, BALL_R * 0.1,
                b.x, b.y, BALL_R
            );
            shade.addColorStop(0, 'rgba(255,255,255,0.45)');
            shade.addColorStop(0.55, 'rgba(255,255,255,0)');
            shade.addColorStop(1, 'rgba(0,0,0,0.38)');
            ctx.fillStyle = shade;
            ctx.beginPath();
            ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
            ctx.fill();

            // Number circle (3D rolling illusion)
            if (b.id !== 0) {
                const rx = Math.sin(b.rollX || 0);
                const ry = Math.sin(b.rollY || 0);
                const facing = Math.cos(b.rollX || 0) * Math.cos(b.rollY || 0);
                if (facing > -0.15) {
                    const nx = b.x + rx * (BALL_R * 0.55);
                    const ny = b.y + ry * (BALL_R * 0.55);
                    const scale = Math.max(0.35, Math.abs(facing));

                    ctx.save();
                    ctx.translate(nx, ny);
                    ctx.scale(scale, scale);
                    ctx.fillStyle = '#ffffff';
                    ctx.beginPath();
                    ctx.arc(0, 0, BALL_R * 0.44, 0, Math.PI * 2);
                    ctx.fill();

                    ctx.fillStyle = '#111111';
                    ctx.font = 'bold 8px sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(String(b.id), 0, 0.5);
                    ctx.restore();
                }
            }
        }
    }

    function castAimRay(cx, cy, angle) {
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        let minT = 950;
        let hitBall = null;

        // Check cushion intersections
        if (dx > 0.0001) minT = Math.min(minT, (TABLE_BOUNDS.right - BALL_R - cx) / dx);
        else if (dx < -0.0001) minT = Math.min(minT, (TABLE_BOUNDS.left + BALL_R - cx) / dx);
        if (dy > 0.0001) minT = Math.min(minT, (TABLE_BOUNDS.bottom - BALL_R - cy) / dy);
        else if (dy < -0.0001) minT = Math.min(minT, (TABLE_BOUNDS.top + BALL_R - cy) / dy);

        // Check ball intersections (sphere-ray with radius 2 * BALL_R)
        const rSum = BALL_R * 2;
        for (const b of balls) {
            if (!b.active || b.id === 0) continue;
            const ocx = cx - b.x;
            const ocy = cy - b.y;
            const proj = ocx * dx + ocy * dy;
            const c = ocx * ocx + ocy * ocy - rSum * rSum;
            const disc = proj * proj - c;
            if (disc >= 0) {
                const t = -proj - Math.sqrt(disc);
                if (t > 0 && t < minT) {
                    minT = t;
                    hitBall = b;
                }
            }
        }

        return {
            endX: cx + dx * minT,
            endY: cy + dy * minT,
            hitBall,
        };
    }

    function drawAiming() {
        if (isMoving || gameOver) return;
        const cue = balls.find((b) => b.id === 0);
        if (!cue || !cue.active) return;

        // Draw Pro Bot's cue stick only (hide its AIM guideline from player)
        if (currentTurn !== myIndex) {
            if (isBotMatch && botAimAngle !== null) {
                const cos = Math.cos(botAimAngle);
                const sin = Math.sin(botAimAngle);
                ctx.lineCap = 'round';
                ctx.strokeStyle = '#94a3b8';
                ctx.lineWidth = 5.5;
                ctx.beginPath();
                ctx.moveTo(cue.x - cos * 22, cue.y - sin * 22);
                ctx.lineTo(cue.x - cos * 210, cue.y - sin * 210);
                ctx.stroke();
            }
            return;
        }

        // Highlight cue ball if Ball-in-Hand
        if (ballInHand) {
            ctx.strokeStyle = '#f5b942';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(cue.x, cue.y, BALL_R + 5, 0, Math.PI * 2);
            ctx.stroke();
        }

        const equipped = getEquippedCue();
        const ray = castAimRay(cue.x, cue.y, aimAngle);
        const maxAimDist = equipped.id === 'legend' ? 950 : 320 * equipped.aimMult;
        const rawDist = Math.hypot(ray.endX - cue.x, ray.endY - cue.y);
        const drawDist = Math.min(rawDist, maxAimDist);
        const drawEndX = cue.x + Math.cos(aimAngle) * drawDist;
        const drawEndY = cue.y + Math.sin(aimAngle) * drawDist;
        const reachedHit = rawDist <= maxAimDist;

        // Helper to draw a ray with 1 cushion bounce
        function drawReflectedSegment(sx, sy, vx, vy, maxLen, color, dashed) {
            ctx.save();
            ctx.strokeStyle = color;
            ctx.setLineDash(dashed ? [7, 5] : []);
            ctx.lineWidth = dashed ? 2 : 2.2;

            let t = maxLen;
            let hitX = false;
            let hitY = false;
            if (vx > 0.0001) {
                const tx = (TABLE_BOUNDS.right - BALL_R - sx) / vx;
                if (tx < t) { t = tx; hitX = true; hitY = false; }
            } else if (vx < -0.0001) {
                const tx = (TABLE_BOUNDS.left + BALL_R - sx) / vx;
                if (tx < t) { t = tx; hitX = true; hitY = false; }
            }
            if (vy > 0.0001) {
                const ty = (TABLE_BOUNDS.bottom - BALL_R - sy) / vy;
                if (ty < t) { t = ty; hitY = true; hitX = false; }
            } else if (vy < -0.0001) {
                const ty = (TABLE_BOUNDS.top + BALL_R - sy) / vy;
                if (ty < t) { t = ty; hitY = true; hitX = false; }
            }

            const bx = sx + vx * t;
            const by = sy + vy * t;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(bx, by);
            ctx.stroke();

            const rem = Math.min(maxLen - t, 110);
            if (rem > 5 && (hitX || hitY)) {
                const rvx = hitX ? -vx : vx;
                const rvy = hitY ? -vy : vy;
                ctx.save();
                ctx.beginPath();
                ctx.rect(TABLE_BOUNDS.left, TABLE_BOUNDS.top, TABLE_BOUNDS.right - TABLE_BOUNDS.left, TABLE_BOUNDS.bottom - TABLE_BOUNDS.top);
                ctx.clip();
                ctx.beginPath();
                ctx.moveTo(bx, by);
                ctx.lineTo(bx + rvx * rem, by + rvy * rem);
                ctx.stroke();
                ctx.restore();
            }
            ctx.restore();
        }

        let isIllegalTarget = false;
        if (reachedHit && ray.hitBall) {
            const myGroup = playerGroups[myIndex];
            if (myGroup) {
                const remainingGroup = balls.some(
                    (b) => b.active && (myGroup === 'solids' ? b.id >= 1 && b.id <= 7 : b.id >= 9 && b.id <= 15)
                );
                if (remainingGroup) {
                    isIllegalTarget = myGroup === 'solids' ? ray.hitBall.id > 7 : ray.hitBall.id < 9;
                } else {
                    isIllegalTarget = ray.hitBall.id !== 8;
                }
            } else if (ray.hitBall.id === 8) {
                isIllegalTarget = true;
            }
        }

        // Long aiming guideline (with cushion bounce if no ball hit)
        if (!ray.hitBall && reachedHit) {
            drawReflectedSegment(cue.x, cue.y, Math.cos(aimAngle), Math.sin(aimAngle), maxAimDist, 'rgba(255, 255, 255, 0.72)', true);
        } else {
            ctx.save();
            ctx.strokeStyle = isIllegalTarget ? '#ef4444' : 'rgba(255, 255, 255, 0.72)';
            ctx.setLineDash([7, 5]);
            ctx.lineWidth = isIllegalTarget ? 2.6 : 2;
            ctx.beginPath();
            ctx.moveTo(cue.x, cue.y);
            ctx.lineTo(drawEndX, drawEndY);
            ctx.stroke();
            ctx.restore();
        }

        // Ghost ball at impact point
        if (reachedHit) {
            ctx.save();
            ctx.strokeStyle = isIllegalTarget ? '#ef4444' : 'rgba(255, 255, 255, 0.65)';
            ctx.lineWidth = isIllegalTarget ? 2.8 : 1.5;
            ctx.beginPath();
            ctx.arc(ray.endX, ray.endY, BALL_R, 0, Math.PI * 2);
            ctx.stroke();

            if (isIllegalTarget && ray.hitBall) {
                // Red ring around the illegal target ball + bold X on ghost ball
                ctx.beginPath();
                ctx.arc(ray.hitBall.x, ray.hitBall.y, BALL_R + 4, 0, Math.PI * 2);
                ctx.stroke();

                ctx.beginPath();
                ctx.moveTo(ray.endX - 5, ray.endY - 5);
                ctx.lineTo(ray.endX + 5, ray.endY + 5);
                ctx.moveTo(ray.endX + 5, ray.endY - 5);
                ctx.lineTo(ray.endX - 5, ray.endY + 5);
                ctx.stroke();
            }
            ctx.restore();

            // Target ball predicted direction (with cushion bounce!)
            if (ray.hitBall && !isIllegalTarget) {
                const tx = ray.hitBall.x - ray.endX;
                const ty = ray.hitBall.y - ray.endY;
                const tLen = Math.hypot(tx, ty) || 1;
                const targetLineLen = equipped.id === 'legend' ? 220 : 85 * equipped.aimMult;
                drawReflectedSegment(ray.hitBall.x, ray.hitBall.y, tx / tLen, ty / tLen, targetLineLen, 'rgba(245, 185, 66, 0.88)', false);
            }
        }

        // Detailed cue stick behind cue ball (uses equipped Cue colors)
        const pullBack = 16 + (Number(powerSlider.value) / 100) * 35;
        const stickLen = 195;
        const cos = Math.cos(aimAngle);
        const sin = Math.sin(aimAngle);
        const sx = cue.x - cos * pullBack;
        const sy = cue.y - sin * pullBack;
        const ex = cue.x - cos * (pullBack + stickLen);
        const ey = cue.y - sin * (pullBack + stickLen);

        ctx.lineCap = 'round';
        // Shaft
        ctx.strokeStyle = equipped.shaft;
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        // Butt wrap
        ctx.strokeStyle = equipped.wrap;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(cue.x - cos * (pullBack + stickLen * 0.55), cue.y - sin * (pullBack + stickLen * 0.55));
        ctx.lineTo(ex, ey);
        ctx.stroke();

        // Tip
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - cos * 5, sy - sin * 5);
        ctx.stroke();
    }

    function renderLoop() {
        drawTable();
        drawBalls();
        drawAiming();
        requestAnimationFrame(renderLoop);
    }

    initRack();
    // Run physics on setInterval so it never pauses when tab is minimized
    setInterval(stepPhysics, 1000 / 60);
    renderLoop();
})();
