const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const db = require('./db');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    },
}));

const rateMap = new Map();
app.use('/api', (req, res, next) => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const entry = rateMap.get(ip) || { count: 0, resetAt: now + 60000 };
    if (now > entry.resetAt) {
        entry.count = 0;
        entry.resetAt = now + 60000;
    }
    entry.count += 1;
    rateMap.set(ip, entry);
    if (entry.count > 120) return res.status(429).json({ error: 'Too many requests' });
    next();
});

const BOT_TOKEN = process.env.BOT_TOKEN || '';

// Only accept Telegram-hosted profile photos (blocks tracking/malicious URLs)
function sanitizePhoto(url) {
    if (typeof url !== 'string') return '';
    const ok = /^https:\/\/(t\.me|[a-z0-9-]+\.(telegram-cdn\.org|cdn-telegram\.org|telesco\.pe))\/[^\s"'<>]{1,300}$/i;
    return ok.test(url) ? url : '';
}

function authUser(req) {
    const initData = req.headers['x-telegram-init-data'] || req.body?.initData;
    if (BOT_TOKEN) {
        const tgUser = db.verifyTelegramInitData(initData, BOT_TOKEN);
        if (!tgUser) return null;
        const name = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ') || 'Player';
        return db.getOrCreateUser(tgUser.id, name);
    }
    // Local dev fallback when BOT_TOKEN is not set
    const devId = req.body?.userId || req.query?.userId || 'local_dev';
    const devName = req.body?.name || req.query?.name || 'Player';
    return db.getOrCreateUser(devId, devName);
}

app.post('/api/auth', (req, res) => {
    const user = authUser(req);
    if (!user) return res.status(401).json({ error: 'Unauthorized Telegram initData' });
    res.json({ user });
});

app.get('/api/leaderboard', (req, res) => {
    res.json({ leaderboard: db.getLeaderboard(10) });
});

app.post('/api/checkin', (req, res) => {
    const user = authUser(req);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    const today = new Date().toDateString();
    if (user.lastCheckinDate === today) return res.status(400).json({ error: 'Already claimed today' });
    const rewards = [5, 10, 15, 15, 20, 25, 45];
    const reward = rewards[user.checkinDay % 7];
    user.coins += reward;
    user.checkinDay = (user.checkinDay % 7) + 1;
    user.lastCheckinDate = today;
    db.saveDB();
    res.json({ user, reward });
});

app.post('/api/adexium-ad', async (req, res) => {
    const { telegramId, firstName, isPremium } = req.body || {};
    try {
        const resp = await fetch('https://bid.tgads.live/bot-request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                wid: 'b169dca3-8012-4912-9aee-72551c719c3f',
                language: 'en',
                isPremium: Boolean(isPremium),
                firstName: String(firstName || 'Player').slice(0, 20),
                telegramId: String(telegramId || '123456789'),
            }),
        });
        const data = await resp.json();
        res.json(data);
    } catch {
        res.json({ error: 'Ad unavailable' });
    }
});

app.post('/api/ad-reward', (req, res) => {
    const user = authUser(req);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    const today = new Date().toDateString();
    if (user.lastAdDate !== today) {
        user.adsToday = 0;
        user.adPacks = [0, 0, 0, 0, 0, 0];
        user.lastAdDate = today;
    }
    if (!Array.isArray(user.adPacks) || user.adPacks.length !== 6) {
        user.adPacks = [0, 0, 0, 0, 0, 0];
    }
    const packIdx = Number(req.body?.packIndex);
    if (!Number.isInteger(packIdx) || packIdx < 0 || packIdx >= 6) {
        return res.status(400).json({ error: 'Invalid ad pack' });
    }
    if (user.adPacks[packIdx] >= 5 || user.adsToday >= 30) {
        return res.status(400).json({ error: 'Ad pack limit reached' });
    }
    user.adPacks[packIdx] += 1;
    user.adsToday += 1;
    const bonus = user.adsToday === 30 ? 50 : 0;
    user.coins += 5 + bonus;
    db.saveDB();
    res.json({ user, bonus });
});

const CUE_PRICES = { classic: 0, carbon: 300, emerald: 800, legend: 2000 };
app.post('/api/buy-cue', (req, res) => {
    const user = authUser(req);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    const { cueId } = req.body;
    if (!(cueId in CUE_PRICES)) return res.status(400).json({ error: 'Invalid cue' });
    if (user.ownedCues.includes(cueId)) {
        user.equippedCue = cueId;
        db.saveDB();
        return res.json({ user });
    }
    const price = CUE_PRICES[cueId];
    if (user.coins < price) return res.status(400).json({ error: 'Insufficient coins' });
    user.coins -= price;
    user.ownedCues.push(cueId);
    user.equippedCue = cueId;
    db.saveDB();
    res.json({ user });
});

app.post('/api/spin', (req, res) => {
    const user = authUser(req);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    if ((user.spinTickets || 0) <= 0) return res.status(400).json({ error: 'No free spins left' });
    user.spinTickets -= 1;
    const r = Math.random();
    let segIdx = 0;
    let prize = 0;
    if (r < 0.35) { segIdx = 0; prize = 0; }
    else if (r < 0.65) { segIdx = 1; prize = 10; }
    else if (r < 0.85) { segIdx = 2; prize = 25; }
    else if (r < 0.95) { segIdx = 3; prize = 50; }
    else { segIdx = 4; prize = 100; }
    user.coins += prize;
    db.saveDB();
    res.json({ user, segIdx, prize });
});

app.post('/api/match-result', (req, res) => {
    const user = authUser(req);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    const { won, isBotMatch, stake } = req.body;
    if (won) {
        user.coins += isBotMatch ? 25 : 0;
        user.wins += 1;
    } else {
        if (isBotMatch) {
            user.coins = Math.max(0, user.coins - (Number(stake) || 25));
        }
        user.losses += 1;
    }
    db.saveDB();
    res.json({ user });
});

// Matchmaking queues grouped by stake amount (e.g. 100, 500, 1000)
const waitingQueues = new Map();
const rooms = new Map();
let roomCounter = 1;

const BOT_FALLBACK_MS = 6000;

function createRoom(p1, p2, stake) {
    const roomId = `room_${roomCounter++}`;
    const isBotMatch = p2 === null;
    const pot = stake * 2;
    const rake = 0;
    const prize = pot;

    const room = { id: roomId, players: [p1, p2], isBotMatch, stake, prize, rake };
    rooms.set(roomId, room);

    p1.roomId = roomId;
    p1.playerIndex = 0;

    p1.ws.send(JSON.stringify({
        type: 'match_found',
        roomId,
        playerIndex: 0,
        yourTurn: true,
        isBotMatch,
        stake,
        prize,
        opponent: isBotMatch
            ? { id: 'pro_bot', name: 'Pro Bot (GM)', isBot: true }
            : { id: p2.info.id, name: p2.info.name, photo: p2.info.photo || '', isBot: false }
    }));

    if (p2) {
        p2.roomId = roomId;
        p2.playerIndex = 1;
        p2.ws.send(JSON.stringify({
            type: 'match_found',
            roomId,
            playerIndex: 1,
            yourTurn: false,
            isBotMatch: false,
            stake,
            prize,
            opponent: { id: p1.info.id, name: p1.info.name, photo: p1.info.photo || '', isBot: false }
        }));
    }
}

wss.on('connection', (ws) => {
    const client = {
        ws,
        info: { id: `anon_${Math.random().toString(36).slice(2, 8)}`, name: 'Player' },
        roomId: null,
        playerIndex: 0,
        stake: 100,
    };

    ws.on('message', (raw) => {
        let msg;
        try {
            msg = JSON.parse(raw);
        } catch {
            return;
        }

        if (msg.type === 'find_match') {
            if (msg.player) {
                // Prefer Telegram-verified identity (name + photo) when BOT_TOKEN is set
                const verified = BOT_TOKEN ? db.verifyTelegramInitData(msg.initData, BOT_TOKEN) : null;
                const vName = verified
                    ? [verified.first_name, verified.last_name].filter(Boolean).join(' ')
                    : '';
                client.info = {
                    id: String(verified ? verified.id : msg.player.id || client.info.id).slice(0, 32),
                    name: String(vName || msg.player.name || 'Player').slice(0, 20),
                    photo: sanitizePhoto(verified ? verified.photo_url : msg.player.photo),
                };
            }
            const STAKES = [25, 50, 75, 100];
            const stake = Number(msg.stake);
            if (!STAKES.includes(stake)) return;
            client.stake = stake;

            if (!waitingQueues.has(stake)) waitingQueues.set(stake, []);
            const queue = waitingQueues.get(stake);

            const oppIdx = queue.findIndex((c) => c.ws.readyState === WebSocket.OPEN && c !== client);
            if (oppIdx !== -1) {
                const opponent = queue.splice(oppIdx, 1)[0];
                if (opponent.botTimer) {
                    clearTimeout(opponent.botTimer);
                    opponent.botTimer = null;
                }
                // Randomize who breaks first (50/50)
                if (Math.random() < 0.5) {
                    createRoom(opponent, client, stake);
                } else {
                    createRoom(client, opponent, stake);
                }
            } else {
                queue.push(client);
                ws.send(JSON.stringify({ type: 'searching', stake }));
                client.botTimer = setTimeout(() => {
                    const idx = queue.indexOf(client);
                    if (idx !== -1) {
                        queue.splice(idx, 1);
                        if (client.ws.readyState === WebSocket.OPEN) {
                            createRoom(client, null, stake);
                        }
                    }
                }, BOT_FALLBACK_MS);
            }
        } else if (msg.type === 'cancel_search') {
            if (client.botTimer) {
                clearTimeout(client.botTimer);
                client.botTimer = null;
            }
            const queue = waitingQueues.get(client.stake);
            if (queue) {
                const idx = queue.indexOf(client);
                if (idx !== -1) queue.splice(idx, 1);
            }
        } else if (msg.type === 'match_end') {
            const room = rooms.get(client.roomId);
            if (room) {
                rooms.delete(client.roomId);
                client.roomId = null;
            }
        } else if (msg.type === 'leave_match') {
            const room = rooms.get(client.roomId);
            if (room) {
                if (!room.isBotMatch) {
                    const other = room.players[1 - client.playerIndex];
                    if (other && other.ws.readyState === WebSocket.OPEN) {
                        other.ws.send(JSON.stringify({ type: 'opponent_disconnected' }));
                    }
                }
                rooms.delete(client.roomId);
                client.roomId = null;
            }
        } else if (['shot', 'ball_in_hand', 'emote'].includes(msg.type)) {
            const room = rooms.get(client.roomId);
            if (!room || room.isBotMatch) return;
            const other = room.players[1 - client.playerIndex];
            if (other && other.ws.readyState === WebSocket.OPEN) {
                const outType = msg.type === 'shot' ? 'opponent_shot' : msg.type === 'ball_in_hand' ? 'opponent_ball_in_hand' : 'emote';
                other.ws.send(JSON.stringify({ ...msg, type: outType, fromPlayer: client.playerIndex }));
            }
        }
    });

    ws.on('close', () => {
        const queue = waitingQueues.get(client.stake);
        if (queue) {
            const idx = queue.indexOf(client);
            if (idx !== -1) queue.splice(idx, 1);
        }
        if (client.roomId) {
            const room = rooms.get(client.roomId);
            if (room) {
                const other = room.players[1 - client.playerIndex];
                if (other && other.ws.readyState === WebSocket.OPEN) {
                    other.ws.send(JSON.stringify({ type: 'opponent_disconnected' }));
                }
                rooms.delete(client.roomId);
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`8-Ball Pool PvP Telegram Mini App running on http://localhost:${PORT}`);
});
