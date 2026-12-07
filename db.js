const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_PATH = path.join(__dirname, 'db.json');

let store = { users: {}, withdrawals: [] };
if (fs.existsSync(DB_PATH)) {
    try {
        store = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    } catch {
        store = { users: {}, withdrawals: [] };
    }
}

function saveDB() {
    fs.writeFileSync(DB_PATH, JSON.stringify(store, null, 2));
}

function verifyTelegramInitData(initData, botToken) {
    if (!botToken || !initData) return null;
    try {
        const params = new URLSearchParams(initData);
        const hash = params.get('hash');
        if (!hash) return null;
        params.delete('hash');
        const dataCheckString = Array.from(params.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => `${k}=${v}`)
            .join('\n');
        const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
        const calcHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
        if (calcHash !== hash) return null;
        const userStr = params.get('user');
        return userStr ? JSON.parse(userStr) : null;
    } catch {
        return null;
    }
}

function getOrCreateUser(id, name = 'Player') {
    const uid = String(id);
    if (!store.users[uid]) {
        store.users[uid] = {
            id: uid,
            name,
            coins: 99999, // Test balance; set to 100 for production
            wins: 0,
            losses: 0,
            ownedCues: ['classic'],
            equippedCue: 'classic',
            adsToday: 0,
            lastAdDate: '',
            checkinDay: 0,
            lastCheckinDate: '',
        };
        saveDB();
    } else if (name && name !== 'Player') {
        store.users[uid].name = name;
    }
    return store.users[uid];
}

function getLeaderboard(limit = 10) {
    return Object.values(store.users)
        .sort((a, b) => b.wins - a.wins || b.coins - a.coins)
        .slice(0, limit)
        .map((u, i) => ({
            rank: i + 1,
            name: u.name,
            wins: u.wins,
            coins: u.coins,
        }));
}

module.exports = {
    store,
    saveDB,
    verifyTelegramInitData,
    getOrCreateUser,
    getLeaderboard,
};
