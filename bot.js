// UT BOT TITAN - ETHFIUSDTPERP - Liquid Charts Pro (UDIX)
// Dynamic flow | Compound 1.5x | Leverage 100x | 1 trade at a time

let capital = 20.0;
let position = 0;
let entryPrice = 0;
let winStreak = 0;
let currentRisk = 1.0;
let inPosition = false;
let trailingStopPrice = 0;
let trailActive = false;
let leverageUsed = 100;
let lossStreak = 0;

function UDI.onInit() {
    return {
        caption: "UT BOT TITAN [ETHFIUSDTPERP] - Dynamic Flow",
        plots: [
            { name: "upperBand", type: "line", color: "#4ECDC4", width: 1 },
            { name: "lowerBand", type: "line", color: "#FF6B6B", width: 1 },
            { name: "ema200H4", type: "line", color: "#FFD700", width: 2 },
            { name: "signalLong", type: "shape", shape: "arrowup", color: "#00FF00", size: 1.5, location: "belowbar" },
            { name: "signalExit", type: "shape", shape: "arrowdown", color: "#FF0000", size: 1.5, location: "abovebar" },
            { name: "trailingStop", type: "line", color: "#FFD700", width: 1, style: "dashed" }
        ],
        settingsFields: [
            { name: "atrPeriod", caption: "ATR Period", type: "integer", default: 14, min: 1, max: 50 },
            { name: "atrMult", caption: "ATR Multiplier", type: "number", default: 1.35, min: 0.5, max: 3, step: 0.1 },
            { name: "riskBase", caption: "Base Risk ($)", type: "number", default: 1.0, min: 0.5, max: 50, step: 0.5 },
            { name: "rrPips", caption: "RR Multiplier", type: "number", default: 5.0, min: 2, max: 10, step: 0.5 },
            { name: "maxLev", caption: "Max Leverage", type: "integer", default: 100, min: 10, max: 100 },
            { name: "trailStart", caption: "Trail Start (ATR)", type: "number", default: 1.4, min: 1, max: 3, step: 0.1 },
            { name: "trailStep", caption: "Trail Step (ATR)", type: "number", default: 0.4, min: 0.3, max: 1, step: 0.1 }
        ]
    };
}

function UDI.onCalculate(data, output) {
    if (data.symbol !== "ETHFIUSDTPERP") return;

    const settings = UDI.getSettings();
    const atrPeriod = settings.atrPeriod;
    const atrMult = settings.atrMult;
    const riskBase = settings.riskBase;
    const rr = settings.rrPips;
    const maxLev = settings.maxLev;
    const trailStart = settings.trailStart;
    const trailStep = settings.trailStep;

    const close = data.valueData[data.valueCount - 1];
    const high = data.barData[data.valueCount - 1].high;
    const low = data.barData[data.valueCount - 1].low;
    const volume = data.barData[data.valueCount - 1].volume;

    // === TENDENCIA MACRO (H4) ===
    const ema200H4 = UDI.ema(200, "close", "4h");
    const isBullTrend = close > ema200H4;
    output.values[2][data.valueCount - 1] = ema200H4; // Plot EMA200

    // === MOMENTUM MESO (1h) ===
    const rsi1h = UDI.rsi(14, "close", "1h");
    const volSMA1h = UDI.sma(20, "volume", "1h");
    const isStrong = rsi1h > 55 && volume > volSMA1h * 1.5;

    // === UT BOT MICRO (3m) ===
    const atr = UDI.atr(atrPeriod);
    if (!atr || !isBullTrend || !isStrong || inPosition) return;

    const hlc3 = (high + low + close) / 3;
    const upperBand = hlc3 + (atr * atrMult);
    const lowerBand = hlc3 - (atr * atrMult);
    output.values[0][data.valueCount - 1] = upperBand; // Plot upper
    output.values[1][data.valueCount - 1] = lowerBand; // Plot lower

    const prevUpper = output.values[0][data.valueCount - 2];
    const signal = (close > prevUpper) ? 1 : 0;

    // === ENTRADA LONG ===
    if (signal === 1 && !inPosition && lossStreak < 3) {
        if (winStreak >= 1) currentRisk = riskBase * Math.pow(1.5, winStreak);
        currentRisk = Math.min(currentRisk, capital * 0.10);

        const stopDist = atr * 2;
        const pipValue = 0.001;
        const stopPips = stopDist / pipValue;
        const size = (currentRisk * leverageUsed) / stopDist;

        const marginUsed = (size * close) / leverageUsed;
        if (marginUsed > capital * 0.5) {
            Framework.log("Margin exceeded - skip trade");
            return;
        }

        try {
            Framework.placeOrder({
                symbol: "ETHFIUSDTPERP",
                side: "buy",
                type: "market",
                quantity: size
            });

            position = size;
            entryPrice = close;
            inPosition = true;
            trailActive = false;
            trailingStopPrice = entryPrice - stopDist;

            const tpPrice = entryPrice + (stopDist * rr);

            Framework.placeOrder({
                symbol: "ETHFIUSDTPERP",
                side: "sell",
                type: "stop",
                quantity: size,
                stopPrice: trailingStopPrice
            });
            Framework.placeOrder({
                symbol: "ETHFIUSDTPERP",
                side: "sell",
                type: "limit",
                quantity: size,
                price: tpPrice
            });

            output.values[3][data.valueCount - 1] = close; // Plot signal long
            Framework.log(`LONG @ ${close.toFixed(4)} | Risk: ${stopPips} pips ($${currentRisk.toFixed(2)}) | Size: ${size.toFixed(6)} | Target: ${(stopPips * rr).toFixed(0)} pips`);
        } catch (e) {
            Framework.log("Order failed: " + e.message);
        }
    }

    // === GESTIÓN DE POSICIÓN ===
    if (inPosition && position > 0) {
        const stopDist = atr * 2;
        const profitPips = (close - entryPrice) / 0.001;

        if (!trailActive && profitPips >= (atr * trailStart / 0.001)) {
            trailActive = true;
            trailingStopPrice = close - (atr * trailStep);
            Framework.log(`Trailing activated at ${trailingStopPrice.toFixed(4)}`);
        }
        if (trailActive) {
            const newTrail = close - (atr * trailStep);
            if (newTrail > trailingStopPrice) {
                trailingStopPrice = newTrail;
                output.values[5][data.valueCount - 1] = trailingStopPrice; // Plot trailing
            }
        }

        const currentStop = trailActive ? trailingStopPrice : (entryPrice - stopDist);
        output.values[5][data.valueCount - 1] = currentStop;

        if (low <= currentStop) {
            exitPosition(currentStop, false, settings);
            output.values[4][data.valueCount - 1] = currentStop; // Plot exit
            return;
        }

        const tpPrice = entryPrice + (stopDist * rr);
        if (high >= tpPrice) {
            exitPosition(tpPrice, true, settings);
            output.values[4][data.valueCount - 1] = tpPrice; // Plot exit
            return;
        }
    }
}

function exitPosition(exitPrice, isWin, settings) {
    const pnlPips = Math.abs((exitPrice - entryPrice) / 0.001) * (isWin ? 1 : -1);
    const pnl = position * (exitPrice - entryPrice) * leverageUsed;
    capital += pnl;

    if (isWin) {
        winStreak++;
        lossStreak = 0;
        Framework.log(`TP hit at ${pnlPips.toFixed(0)} pips! PnL: $${pnl.toFixed(2)} | Capital: $${capital.toFixed(2)} | Streak: ${winStreak}`);
    } else {
        winStreak = 0;
        lossStreak++;
        currentRisk = settings.riskBase;
        Framework.log(`Stop hit at ${Math.abs(pnlPips).toFixed(0)} pips. PnL: $${pnl.toFixed(2)} | Capital: $${capital.toFixed(2)} | Loss Streak: ${lossStreak}`);
        if (lossStreak >= 3) {
            Framework.log("3 losses - pausing 1 hour");
            // Implement pause logic if needed
        }
    }

    position = 0;
    inPosition = false;
    trailActive = false;
}
