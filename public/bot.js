/**
 * Pro Bot AI (Hard / Grandmaster Level)
 * Uses ghost-ball geometry, line-of-sight obstacle checks,
 * cut-angle optimization, and scratch avoidance.
 */
window.ProBot = {
    isPathClear(x1, y1, x2, y2, balls, ignoreIds, ballRadius) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const lenSq = dx * dx + dy * dy;
        if (lenSq < 1e-6) return true;
        const clearance = ballRadius * 1.98;

        for (const b of balls) {
            if (!b.active || ignoreIds.includes(b.id)) continue;
            const t = Math.max(0, Math.min(1, ((b.x - x1) * dx + (b.y - y1) * dy) / lenSq));
            const px = x1 + t * dx;
            const py = y1 + t * dy;
            const dist = Math.hypot(b.x - px, b.y - py);
            if (dist < clearance) return false;
        }
        return true;
    },

    getLegalTargets(balls, botGroup) {
        const active = balls.filter((b) => b.active && b.id !== 0);
        if (!botGroup) {
            return active.filter((b) => b.id !== 8);
        }
        const groupBalls = active.filter((b) =>
            botGroup === 'solids' ? b.id >= 1 && b.id <= 7 : b.id >= 9 && b.id <= 15
        );
        if (groupBalls.length > 0) return groupBalls;
        return active.filter((b) => b.id === 8);
    },

    chooseBallInHand(balls, pockets, botGroup, tableBounds, ballRadius) {
        const targets = this.getLegalTargets(balls, botGroup);
        let bestPos = null;
        let bestScore = -Infinity;

        for (const target of targets) {
            for (const pocket of pockets) {
                if (!this.isPathClear(target.x, target.y, pocket.x, pocket.y, balls, [0, target.id], ballRadius)) {
                    continue;
                }
                const dx = target.x - pocket.x;
                const dy = target.y - pocket.y;
                const dist = Math.hypot(dx, dy);
                if (dist < 1) continue;
                const ux = dx / dist;
                const uy = dy / dist;

                // Place cue ball directly behind target ball for a dead-straight shot
                for (const mult of [3.8, 5.5, 7.2]) {
                    const placeDist = ballRadius * mult;
                    const cx = target.x + ux * placeDist;
                    const cy = target.y + uy * placeDist;

                    if (
                        cx < tableBounds.left + ballRadius * 1.4 ||
                        cx > tableBounds.right - ballRadius * 1.4 ||
                        cy < tableBounds.top + ballRadius * 1.4 ||
                        cy > tableBounds.bottom - ballRadius * 1.4
                    ) {
                        continue;
                    }

                    const overlaps = balls.some(
                        (b) => b.active && b.id !== 0 && Math.hypot(b.x - cx, b.y - cy) < ballRadius * 2.1
                    );
                    if (overlaps) continue;

                    const score = 1000 - dist;
                    if (score > bestScore) {
                        bestScore = score;
                        bestPos = { x: cx, y: cy };
                    }
                }
            }
        }

        if (bestPos) return bestPos;
        return {
            x: tableBounds.left + (tableBounds.right - tableBounds.left) * 0.25,
            y: (tableBounds.top + tableBounds.bottom) / 2,
        };
    },

    chooseShot(balls, pockets, botGroup, ballRadius) {
        const cue = balls.find((b) => b.id === 0);
        if (!cue || !cue.active) return { angle: 0, power: 50 };

        const targets = this.getLegalTargets(balls, botGroup);
        if (targets.length === 0) return { angle: 0, power: 50 };

        // Pro Break Shot: full power into the rack
        if (balls.filter((b) => b.active).length === 16) {
            const headBall = targets.reduce((a, b) => (b.y > a.y ? b : a), targets[0]);
            return { angle: Math.atan2(headBall.y - cue.y, headBall.x - cue.x), power: 98 };
        }

        let bestShot = null;
        let bestScore = -Infinity;

        for (const target of targets) {
            for (const pocket of pockets) {
                const pDx = pocket.x - target.x;
                const pDy = pocket.y - target.y;
                const pDist = Math.hypot(pDx, pDy);
                if (pDist < 1) continue;

                const pUx = pDx / pDist;
                const pUy = pDy / pDist;

                // Ghost ball position
                const ghostX = target.x - pUx * (ballRadius * 2);
                const ghostY = target.y - pUy * (ballRadius * 2);

                const cDx = ghostX - cue.x;
                const cDy = ghostY - cue.y;
                const cDist = Math.hypot(cDx, cDy);
                if (cDist < 1) continue;

                const cUx = cDx / cDist;
                const cUy = cDy / cDist;

                // Cut angle alignment (1.0 = dead straight, 0 = 90 deg)
                const alignment = cUx * pUx + cUy * pUy;
                if (alignment < 0.35) continue; // Only high-percentage pro shots

                const path1Clear = this.isPathClear(cue.x, cue.y, ghostX, ghostY, balls, [0, target.id], ballRadius);
                const path2Clear = this.isPathClear(target.x, target.y, pocket.x, pocket.y, balls, [0, target.id], ballRadius);

                if (!path1Clear || !path2Clear) continue;

                // Strongly favor easiest shots: close to pocket (hanger bonus) + short distance + straight cut
                const isDeadStraight = alignment > 0.985;
                const hangerBonus = pDist < 90 ? 300 : 0;
                const score = alignment * 900 + hangerBonus - (cDist + pDist) * 0.85 - (isDeadStraight ? 40 : 0);
                if (score > bestScore) {
                    bestScore = score;
                    const baseAngle = Math.atan2(cDy, cDx);
                    const power = isDeadStraight
                        ? Math.min(62, Math.max(36, 28 + (cDist + pDist) * 0.05))
                        : Math.min(90, Math.max(40, 35 + (cDist + pDist) * 0.07));
                    bestShot = { angle: baseAngle, power };
                }
            }
        }

        if (bestShot) return bestShot;

        // 2-Ball Combo Shot: hit a legal ball into another legal ball near a pocket
        for (const ballA of targets) {
            for (const ballB of targets) {
                if (ballA.id === ballB.id) continue;
                for (const pocket of pockets) {
                    const pDx = pocket.x - ballB.x;
                    const pDy = pocket.y - ballB.y;
                    const pDist = Math.hypot(pDx, pDy);
                    if (pDist > 160 || pDist < 1) continue;
                    const gxB = ballB.x - (pDx / pDist) * (ballRadius * 2);
                    const gyB = ballB.y - (pDy / pDist) * (ballRadius * 2);
                    const aDx = gxB - ballA.x;
                    const aDy = gyB - ballA.y;
                    const aDist = Math.hypot(aDx, aDy);
                    if (aDist < 1) continue;
                    const gxA = ballA.x - (aDx / aDist) * (ballRadius * 2);
                    const gyA = ballA.y - (aDy / aDist) * (ballRadius * 2);
                    if (
                        this.isPathClear(cue.x, cue.y, gxA, gyA, balls, [0, ballA.id], ballRadius) &&
                        this.isPathClear(ballA.x, ballA.y, gxB, gyB, balls, [0, ballA.id, ballB.id], ballRadius) &&
                        this.isPathClear(ballB.x, ballB.y, pocket.x, pocket.y, balls, [0, ballB.id], ballRadius)
                    ) {
                        return { angle: Math.atan2(gyA - cue.y, gxA - cue.x), power: 72 };
                    }
                }
            }
        }

        // Snookered / Blocked: try 1-cushion kick/bank shot by mirroring ghost balls across the 4 rails
        const bounds = { left: 32 + ballRadius, right: 400 - 32 - ballRadius, top: 32 + ballRadius, bottom: 740 - 32 - ballRadius };
        const mirrors = [
            (x, y) => ({ x: 2 * bounds.left - x, y, rail: 'left' }),
            (x, y) => ({ x: 2 * bounds.right - x, y, rail: 'right' }),
            (x, y) => ({ x, y: 2 * bounds.top - y, rail: 'top' }),
            (x, y) => ({ x, y: 2 * bounds.bottom - y, rail: 'bottom' }),
        ];

        for (const target of targets) {
            for (const mirrorFn of mirrors) {
                const m = mirrorFn(target.x, target.y);
                const dx = m.x - cue.x;
                const dy = m.y - cue.y;
                // Find bounce point on the rail
                let t = 1;
                if (m.rail === 'left') t = (bounds.left - cue.x) / (dx || 1);
                else if (m.rail === 'right') t = (bounds.right - cue.x) / (dx || 1);
                else if (m.rail === 'top') t = (bounds.top - cue.y) / (dy || 1);
                else if (m.rail === 'bottom') t = (bounds.bottom - cue.y) / (dy || 1);

                if (t <= 0 || t >= 1) continue;
                const bx = cue.x + dx * t;
                const by = cue.y + dy * t;

                    if (
                        this.isPathClear(cue.x, cue.y, bx, by, balls, [0], ballRadius) &&
                        this.isPathClear(bx, by, target.x, target.y, balls, [0, target.id], ballRadius)
                    ) {
                        return { angle: Math.atan2(by - cue.y, bx - cue.x), power: 55 };
                    }
            }
        }

        // Last resort safety shot: tap closest legal target ball softly so we don't leave an open table
        let closest = targets[0];
        let minDist = Infinity;
        for (const t of targets) {
            const d = Math.hypot(t.x - cue.x, t.y - cue.y);
            if (d < minDist) {
                minDist = d;
                closest = t;
            }
        }
        return {
            angle: Math.atan2(closest.y - cue.y, closest.x - cue.x),
            power: 38,
        };
    },
};
