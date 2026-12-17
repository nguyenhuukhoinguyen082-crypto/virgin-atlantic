import { createCanvas } from '@napi-rs/canvas';
import { CabinClass } from '../types/flight.js';
import { formatCabinClassName } from '../templates/messages.js';
function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}
function drawVectorJet(ctx, cx, cy, scale, color) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.fillStyle = color;
    ctx.beginPath();
    // Fuselage nose -> tail
    ctx.moveTo(18, 0);
    ctx.quadraticCurveTo(14, -3.2, 5, -3.2);
    // Top wing
    ctx.lineTo(-2, -16);
    ctx.lineTo(-6, -16);
    ctx.lineTo(-1, -3.2);
    // Tail upper fin
    ctx.lineTo(-11, -3.2);
    ctx.lineTo(-16, -9);
    ctx.lineTo(-18.5, -9);
    ctx.lineTo(-15, -1.5);
    ctx.lineTo(-18, 0);
    ctx.lineTo(-15, 1.5);
    // Tail lower fin
    ctx.lineTo(-18.5, 9);
    ctx.lineTo(-16, 9);
    ctx.lineTo(-11, 3.2);
    // Bottom wing
    ctx.lineTo(-1, 3.2);
    ctx.lineTo(-6, 16);
    ctx.lineTo(-2, 16);
    ctx.lineTo(5, 3.2);
    ctx.quadraticCurveTo(14, 3.2, 18, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}
function getCabinAccent(cabinClass) {
    switch (cabinClass) {
        case CabinClass.UPPER:
            return {
                bg: '#2F0835',
                fg: '#F7D77E',
                border: '#D4AF37',
                label: 'UPPER CLASS',
            };
        case CabinClass.PREMIUM:
            return {
                bg: '#8C0032',
                fg: '#FFFFFF',
                border: '#E86A92',
                label: 'PREMIUM CABIN',
            };
        case CabinClass.ECONOMY:
            return {
                bg: '#D90429',
                fg: '#FFFFFF',
                border: '#FF6B7F',
                label: 'ECONOMY',
            };
    }
}
function formatUtcDeparture(unixSeconds) {
    const date = new Date(unixSeconds * 1000);
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const day = String(date.getUTCDate()).padStart(2, '0');
    const mon = months[date.getUTCMonth()];
    const year = date.getUTCFullYear();
    const hh = String(date.getUTCHours()).padStart(2, '0');
    const mm = String(date.getUTCMinutes()).padStart(2, '0');
    return {
        dateStr: `${day} ${mon} ${year}`,
        timeStr: `${hh}:${mm} UTC`,
    };
}
function drawBarcode(ctx, x, y, width, height, seedText, color) {
    ctx.fillStyle = color;
    let cursor = x;
    let i = 0;
    while (cursor < x + width) {
        const charCode = seedText.charCodeAt(i % seedText.length);
        const barW = ((charCode + i * 3) % 4) + 1.5;
        const gapW = ((charCode + i) % 3) + 1.5;
        if (cursor + barW <= x + width) {
            ctx.fillRect(cursor, y, barW, height);
        }
        cursor += barW + gapW;
        i++;
    }
}
function truncateText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) {
        return text;
    }
    let out = text;
    while (out.length > 1 && ctx.measureText(`${out}...`).width > maxWidth) {
        out = out.slice(0, -1);
    }
    return `${out}...`;
}
export async function renderBoardingPass(flight, booking) {
    const width = 1200;
    const height = 480;
    const splitX = 860;
    const { dateStr, timeStr } = formatUtcDeparture(flight.departureUnix);
    const accent = getCabinAccent(booking.cabinClass);
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    // Outer card background with rounded corners
    ctx.save();
    drawRoundedRect(ctx, 0, 0, width, height, 24);
    ctx.clip();
    // Main Pass pearl-ivory canvas
    ctx.fillStyle = '#FCF9FC';
    ctx.fillRect(0, 0, splitX, height);
    // Subtle aviation diagonal guilloché pattern in Main Pass
    ctx.strokeStyle = 'rgba(122, 0, 38, 0.035)';
    ctx.lineWidth = 1;
    for (let gx = -height; gx < splitX + height; gx += 26) {
        ctx.beginPath();
        ctx.moveTo(gx, 96);
        ctx.lineTo(gx + height, height);
        ctx.stroke();
    }
    // Right Tear-off Stub deep luxury plum gradient
    const stubBg = ctx.createLinearGradient(splitX, 0, width, height);
    stubBg.addColorStop(0, '#2C0733');
    stubBg.addColorStop(0.55, '#1D0522');
    stubBg.addColorStop(1, '#120315');
    ctx.fillStyle = stubBg;
    ctx.fillRect(splitX, 0, width - splitX, height);
    // Subtle decorative crimson aura on Stub
    const stubGlow = ctx.createRadialGradient(width - 20, height - 30, 10, width - 20, height - 30, 220);
    stubGlow.addColorStop(0, 'rgba(225, 10, 10, 0.24)');
    stubGlow.addColorStop(1, 'rgba(225, 10, 10, 0)');
    ctx.fillStyle = stubGlow;
    ctx.fillRect(splitX, 0, width - splitX, height);
    // Top Virgin Atlantic luxury crimson-to-plum header band (Main Pass)
    const headerGrad = ctx.createLinearGradient(0, 0, splitX, 94);
    headerGrad.addColorStop(0, '#6F0023');
    headerGrad.addColorStop(0.55, '#D90429');
    headerGrad.addColorStop(1, '#4A0D4E');
    ctx.fillStyle = headerGrad;
    ctx.fillRect(0, 0, splitX, 94);
    // Metallic champagne-gold trim line under header across whole card
    const goldGrad = ctx.createLinearGradient(0, 94, width, 94);
    goldGrad.addColorStop(0, '#C79B3B');
    goldGrad.addColorStop(0.5, '#F5DC93');
    goldGrad.addColorStop(1, '#C79B3B');
    ctx.fillStyle = goldGrad;
    ctx.fillRect(0, 92, width, 3);
    // Left vertical Virgin accent ribbon on Main Pass
    const sideGrad = ctx.createLinearGradient(0, 95, 0, height);
    sideGrad.addColorStop(0, '#D90429');
    sideGrad.addColorStop(1, '#3B0840');
    ctx.fillStyle = sideGrad;
    ctx.fillRect(0, 95, 12, height - 95);
    // Header brand text (Main Pass)
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('VIRGIN ATLANTIC', 40, 48);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('BOARDING PASS  •  SKYTEAM ALLIANCE', 40, 72);
    // Header flight pill badge (Main Pass)
    drawRoundedRect(ctx, splitX - 184, 24, 148, 46, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(`VS${flight.flightNumber}`, splitX - 110, 56);
    ctx.textAlign = 'left';
    // Header Stub text
    const stubX = splitX + 32;
    ctx.fillStyle = '#F7D77E';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('SKYTEAM PRIORITY STUB', stubX, 38);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 23px sans-serif';
    ctx.fillText('BOARDING PASS', stubX, 68);
    // Cabin Class Pill + Ref in Main Pass
    drawRoundedRect(ctx, 40, 118, 186, 32, 8);
    ctx.fillStyle = accent.bg;
    ctx.fill();
    ctx.strokeStyle = accent.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = accent.fg;
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(accent.label, 40 + 93, 139);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#6B5C74';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`PNR / REF:  ${booking.bookingRef}`, 244, 139);
    // Hero Route: DEP_IATA  ---✈---  ARR_IATA
    ctx.fillStyle = '#190B21';
    ctx.font = 'bold 62px sans-serif';
    ctx.fillText(flight.depIata, 40, 224);
    const depWidth = ctx.measureText(flight.depIata).width;
    const arrX = 338;
    const lineStart = 40 + depWidth + 24;
    const lineEnd = arrX - 24;
    const midX = (lineStart + lineEnd) / 2;
    // Route track + origin/destination dots
    ctx.strokeStyle = '#C9BBD3';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(lineStart, 203);
    ctx.lineTo(lineEnd, 203);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#8C0032';
    ctx.beginPath();
    ctx.arc(lineStart, 203, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(lineEnd, 203, 4.5, 0, Math.PI * 2);
    ctx.fill();
    // Clear crisp halo behind jet
    ctx.fillStyle = '#FCF9FC';
    ctx.beginPath();
    ctx.arc(midX, 203, 19, 0, Math.PI * 2);
    ctx.fill();
    drawVectorJet(ctx, midX, 203, 0.92, '#D90429');
    ctx.fillStyle = '#190B21';
    ctx.font = 'bold 62px sans-serif';
    ctx.fillText(flight.arrIata, arrX, 224);
    // City / Country subtitles
    ctx.fillStyle = '#6B5C74';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(truncateText(ctx, `${flight.depCity}, ${flight.depCountry}`, 245), 40, 250);
    ctx.fillText(truncateText(ctx, `${flight.arrCity}, ${flight.arrCountry}`, 235), arrX, 250);
    // Dark Plum Luxury Highlight Card (Seat / Terminal / Island)
    const cardGrad = ctx.createLinearGradient(586, 118, 824, 260);
    cardGrad.addColorStop(0, '#37093E');
    cardGrad.addColorStop(1, '#5D0835');
    drawRoundedRect(ctx, 586, 118, 238, 142, 14);
    ctx.fillStyle = cardGrad;
    ctx.fill();
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#F7D77E';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('SEAT', 610, 146);
    ctx.fillText('TERMINAL', 714, 146);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText(booking.seatCode, 610, 196);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 32px sans-serif';
    ctx.fillText(truncateText(ctx, flight.terminal, 96), 714, 192);
    // Subtle gold hairline inside seat card
    ctx.fillStyle = 'rgba(247, 215, 126, 0.28)';
    ctx.fillRect(610, 214, 190, 1);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(truncateText(ctx, flight.islandName.toUpperCase(), 190), 610, 238);
    // Horizontal separator hairline
    ctx.strokeStyle = '#E4D8EA';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(40, 282);
    ctx.lineTo(splitX - 36, 282);
    ctx.stroke();
    // Passenger, Departure, Aircraft Grid
    const fields = [
        { label: 'PASSENGER NAME', value: truncateText(ctx, booking.username.toUpperCase(), 245), x: 40, y: 310 },
        { label: 'CHECK-IN (UTC)', value: `${dateStr} • ${timeStr}`, x: 306, y: 310 },
        { label: 'AIRCRAFT', value: truncateText(ctx, flight.aircraft, 235), x: 586, y: 310 },
    ];
    for (const field of fields) {
        ctx.fillStyle = '#7E6D88';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(field.label, field.x, field.y);
        ctx.fillStyle = '#190B21';
        ctx.font = 'bold 17px sans-serif';
        ctx.fillText(field.value, field.x, field.y + 25);
    }
    // Bottom bar strip + crisp barcode (Main Pass)
    drawRoundedRect(ctx, 40, 364, 784, 84, 12);
    ctx.fillStyle = '#F3ECF6';
    ctx.fill();
    drawBarcode(ctx, 58, 378, 340, 54, `${booking.bookingRef}${flight.flightNumber}${booking.seatCode}${flight.callsign}`, '#190B21');
    ctx.fillStyle = '#6B5C74';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`CABIN: ${formatCabinClassName(booking.cabinClass).toUpperCase()}`, 424, 396);
    ctx.fillText(`CALLSIGN: ${flight.callsign}`, 424, 418);
    ctx.fillStyle = '#8C0032';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('SEE THE WORLD DIFFERENTLY', 424, 438);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#6B5C74';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`FLIGHT ID: ${flight.flightId.slice(0, 10).toUpperCase()}`, 806, 438);
    ctx.textAlign = 'left';
    // --- Tear-off Stub Details (Right Side Dark Plum) ---
    ctx.fillStyle = '#F7D77E';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('PASSENGER', stubX, 130);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(truncateText(ctx, booking.username.toUpperCase(), 274), stubX, 153);
    ctx.fillStyle = '#F7D77E';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('FLIGHT & ROUTE', stubX, 188);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(`VS${flight.flightNumber}  •  ${flight.depIata}`, stubX, 218);
    const leftRouteW = ctx.measureText(`VS${flight.flightNumber}  •  ${flight.depIata}`).width;
    drawVectorJet(ctx, stubX + leftRouteW + 18, 210, 0.58, '#FF5C72');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(flight.arrIata, stubX + leftRouteW + 34, 218);
    // Stub info boxes
    drawRoundedRect(ctx, stubX, 240, 276, 114, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(247, 215, 126, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#F7D77E';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText('CABIN', stubX + 16, 264);
    ctx.fillText('SEAT', stubX + 180, 264);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(formatCabinClassName(booking.cabinClass), stubX + 16, 286);
    ctx.fillStyle = '#F7D77E';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(booking.seatCode, stubX + 180, 288);
    ctx.fillStyle = '#F7D77E';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText('TERMINAL', stubX + 16, 318);
    ctx.fillText('DEPARTURE (UTC)', stubX + 140, 318);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(truncateText(ctx, flight.terminal, 108), stubX + 16, 340);
    ctx.fillText(timeStr, stubX + 140, 340);
    // Stub barcode on light strip for crisp scannability
    drawRoundedRect(ctx, stubX, 372, 276, 76, 10);
    ctx.fillStyle = '#FCF9FC';
    ctx.fill();
    drawBarcode(ctx, stubX + 16, 383, 244, 38, `${booking.bookingRef}${booking.userId}`, '#190B21');
    ctx.fillStyle = '#4A0D4E';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`BOOKING REF: ${booking.bookingRef}`, stubX + 16, 439);
    ctx.restore();
    // Vertical perforated tear line
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.65)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(splitX, 18);
    ctx.lineTo(splitX, height - 18);
    ctx.stroke();
    ctx.setLineDash([]);
    // Top & bottom ticket cutout notches
    ctx.fillStyle = '#1E1B24';
    ctx.beginPath();
    ctx.arc(splitX, 0, 15, 0, Math.PI);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(splitX, height, 15, Math.PI, Math.PI * 2);
    ctx.fill();
    return canvas.toBuffer('image/png');
}
