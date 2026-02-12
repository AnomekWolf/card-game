const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);

app.use(express.static('public'));

let players = {}; 
let playerCount = 0;

// ゲーム状態（変更なし）
let gameState = {
    turnOwner: 'player1',
    player1: { hp: 20, mana: 1, maxMana: 1 },
    player2: { hp: 20, mana: 0, maxMana: 0 }
};

// カードデータ（変更なし）
let cards = [
    { id: 'p1_c1', name: '勇者', cost: 2, owner: 'player1', zone: 'hand', power: 2, toughness: 2, desc: '味方の攻撃力を+1する。' },
    { id: 'p1_c2', name: '聖剣', cost: 1, owner: 'player1', zone: 'hand', power: 3, toughness: 0, desc: '装備品。攻撃時のみ使用可能。' },
    { id: 'p1_d1', name: '薬草', cost: 1, owner: 'player1', zone: 'deck', power: 0, toughness: 0, desc: 'ライフを3回復する。' },
    { id: 'p1_d2', name: '鉄壁', cost: 3, owner: 'player1', zone: 'deck', power: 0, toughness: 5, desc: '防衛専用の盾。' },
    { id: 'p1_d3', name: '古城', cost: 5, owner: 'player1', zone: 'deck', power: 0, toughness: 10, desc: 'すべてのダメージを1軽減する。' },
    { id: 'p2_c1', name: '魔王', cost: 6, owner: 'player2', zone: 'hand', power: 6, toughness: 6, desc: '登場時、相手のカードを1枚破壊する。' },
    { id: 'p2_c2', name: '魔槍', cost: 2, owner: 'player2', zone: 'hand', power: 4, toughness: 0, desc: '貫通ダメージを与える。' },
    { id: 'p2_d1', name: '猛毒', cost: 1, owner: 'player2', zone: 'deck', power: 1, toughness: 1, desc: 'ターン終了時に1ダメージを与える。' },
    { id: 'p2_d2', name: '骸骨', cost: 2, owner: 'player2', zone: 'deck', power: 1, toughness: 1, desc: '破壊されても復活する。' },
    { id: 'p2_d3', name: '墓地', cost: 0, owner: 'player2', zone: 'deck', power: 0, toughness: 0, desc: '墓地にあるカードの数だけ強化される。' }
];

io.on('connection', (socket) => {
    // ログイン
    if (playerCount === 0) {
        players[socket.id] = 'player1';
        playerCount++;
        socket.emit('role_assigned', { role: 'player1', allCards: cards, state: gameState });
    } else if (playerCount === 1) {
        players[socket.id] = 'player2';
        playerCount++;
        socket.emit('role_assigned', { role: 'player2', allCards: cards, state: gameState });
    } else {
        socket.emit('role_assigned', { role: 'spectator', allCards: cards, state: gameState });
    }

    // --- 既存のゲームロジック（省略せずにそのまま残してください） ---
    socket.on('move_card', (data) => {
        const myRole = players[socket.id];
        if (gameState.turnOwner !== myRole) return;
        const target = cards.find(c => c.id === data.cardId);
        if (target) {
            if (target.zone === 'hand' && data.toZone === 'battlefield') {
                if (gameState[myRole].mana >= target.cost) {
                    gameState[myRole].mana -= target.cost;
                    target.zone = data.toZone;
                    io.emit('update_move', { cardId: data.cardId, owner: target.owner, toZone: data.toZone });
                    io.emit('update_state', gameState);
                }
            } else {
                target.zone = data.toZone;
                io.emit('update_move', { cardId: data.cardId, owner: target.owner, toZone: data.toZone });
            }
        }
    });

    socket.on('draw_card', () => {
        const myRole = players[socket.id];
        if (gameState.turnOwner !== myRole) return;
        const targetCard = cards.find(c => c.owner === myRole && c.zone === 'deck');
        if (targetCard) {
            targetCard.zone = 'hand';
            io.emit('update_move', { cardId: targetCard.id, owner: myRole, toZone: 'hand' });
        }
    });

    socket.on('attack_action', (data) => {
        const myRole = players[socket.id];
        if (gameState.turnOwner !== myRole) return;
        const attacker = cards.find(c => c.id === data.cardId);
        if(!attacker) return;
        const opponentRole = (myRole === 'player1') ? 'player2' : 'player1';
        const damage = attacker.power || 0;
        if (damage > 0) {
            gameState[opponentRole].hp -= damage;
            io.emit('update_state', gameState);
            io.emit('update_tap', { cardId: attacker.id });
            if (gameState[opponentRole].hp <= 0) io.emit('game_over', { winner: myRole });
        }
    });

    socket.on('end_turn', () => {
        const currentRole = players[socket.id];
        if (gameState.turnOwner !== currentRole) return;
        const nextRole = (currentRole === 'player1') ? 'player2' : 'player1';
        gameState.turnOwner = nextRole;
        if (gameState[nextRole].maxMana < 10) gameState[nextRole].maxMana++;
        gameState[nextRole].mana = gameState[nextRole].maxMana;
        io.emit('update_state', gameState);
        io.emit('untap_all', { owner: nextRole });
    });

    // ■ 【追加】チャット機能
    socket.on('send_chat', (message) => {
        const role = players[socket.id] || 'Spectator';
        // HTMLタグを防ぐ（簡易サニタイズ）
        const safeMessage = message.replace(/</g, "&lt;").replace(/>/g, "&gt;");
        
        console.log(`Chat from ${role}: ${safeMessage}`);
        
        // 全員に送信（送信者本人含む）
        io.emit('receive_chat', {
            sender: role,
            text: safeMessage,
            timestamp: new Date().toLocaleTimeString()
        });
    });

    socket.on('disconnect', () => {
        if (players[socket.id]) {
            playerCount--;
            delete players[socket.id];
        }
    });
});

const PORT = process.env.PORT || 3000; // Renderが指定するポートを使う
http.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});