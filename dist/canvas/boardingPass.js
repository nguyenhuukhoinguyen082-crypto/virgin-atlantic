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
function getCabinAccent(cabinClass) {
    switch (cabinClass) {
        case CabinClass.UPPER:
            return { bg: '#4A0D4E', fg: '#F7D070', label: 'UPPER CLASS' };
        case CabinClass.PREMIUM:
            return { bg: '#A50B5E', fg: '#FFFFFF', label: 'PREMIUM' };
        case CabinClass.ECONOMY:
            return { bg: '#D90429', fg: '#FFFFFF', label: 'ECONOMY' };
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
function drawBarcode(ctx, x, y, width, height, seedText) {
    ctx.fillStyle = '#1A0E24';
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
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    // Outer card background
    ctx.fillStyle = '#FAF8FB';
    drawRoundedRect(ctx, 0, 0, width, height, 24);
    ctx.fill();
    // Clip everything inside outer card rounded shape
    ctx.save();
    drawRoundedRect(ctx, 0, 0, width, height, 24);
    ctx.clip();
    // Header gradient band
    const grad = ctx.createLinearGradient(0, 0, width, 96);
    grad.addColorStop(0, '#8A002A');
    grad.addColorStop(0.55, '#E10A0A');
    grad.addColorStop(1, '#4A0D4E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, 96);
    // Subtle decorative sheen circles in header
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.arc(820, 12, 110, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(1140, 84, 85, 0, Math.PI * 2);
    ctx.fill();
    // Header brand text (Main Pass)
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('VIRGIN ATLANTIC', 44, 54);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('BOARDING PASS  •  SKYTEAM PARTNER', 44, 77);
    // Header flight badge (Main Pass)
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(`VS${flight.flightNumber}`, splitX - 40, 61);
    ctx.textAlign = 'left';
    // Header Stub text
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('BOARDING PASS', splitX + 34, 52);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`VS${flight.flightNumber}  •  ${booking.bookingRef}`, splitX + 34, 74);
    // Cabin accent pill in main pass
    const accent = getCabinAccent(booking.cabinClass);
    drawRoundedRect(ctx, 44, 122, 184, 34, 8);
    ctx.fillStyle = accent.bg;
    ctx.fill();
    ctx.fillStyle = accent.fg;
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(accent.label, 44 + 92, 144);
    ctx.textAlign = 'left';
    // Status tag
    ctx.fillStyle = '#6B7280';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`BOOKING REF: ${booking.bookingRef}`, 246, 144);
    // Main Route Hero: DEP_IATA  --->  ARR_IATA
    ctx.fillStyle = '#1A0E24';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText(flight.depIata, 44, 232);
    // Stylized route line & plane glyph
    const depWidth = ctx.measureText(flight.depIata).width;
    const lineStart = 44 + depWidth + 24;
    const arrX = 330;
    const lineEnd = arrX - 24;
    const midX = (lineStart + lineEnd) / 2;
    ctx.strokeStyle = '#D1C7D8';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(lineStart, 212);
    ctx.lineTo(lineEnd, 212);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#E10A0A';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('✈', midX, 221);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1A0E24';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText(flight.arrIata, arrX, 232);
    // City subtitles
    ctx.fillStyle = '#6B7280';
    ctx.font = '15px sans-serif';
    ctx.fillText(truncateText(ctx, `${flight.depCity}, ${flight.depCountry}`, 230), 44, 258);
    ctx.fillText(truncateText(ctx, `${flight.arrCity}, ${flight.arrCountry}`, 250), arrX, 258);
    // Right-side highlight box in Main Pass (Seat & Terminal)
    drawRoundedRect(ctx, 598, 122, 222, 138, 14);
    ctx.fillStyle = '#F2ECF5';
    ctx.fill();
    ctx.fillStyle = '#6B7280';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('SEAT', 622, 152);
    ctx.fillText('TERMINAL', 722, 152);
    ctx.fillStyle = '#8A002A';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(booking.seatCode, 622, 202);
    ctx.fillStyle = '#1A0E24';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(truncateText(ctx, flight.terminal, 84), 722, 198);
    ctx.fillStyle = '#6B7280';
    ctx.font = '12px sans-serif';
    ctx.fillText(truncateText(ctx, flight.islandName, 180), 622, 240);
    // Horizontal hairline divider
    ctx.strokeStyle = '#E4DCE8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(44, 286);
    ctx.lineTo(splitX - 40, 286);
    ctx.stroke();
    // Passenger & Flight Details Grid
    const { dateStr, timeStr } = formatUtcDeparture(flight.departureUnix);
    const fields = [
        { label: 'PASSENGER', value: truncateText(ctx, booking.username.toUpperCase(), 240), x: 44, y: 314 },
        { label: 'CHECK-IN (UTC)', value: `${dateStr} • ${timeStr}`, x: 310, y: 314 },
        { label: 'AIRCRAFT', value: truncateText(ctx, flight.aircraft, 210), x: 598, y: 314 },
    ];
    for (const field of fields) {
        ctx.fillStyle = '#6B7280';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(field.label, field.x, field.y);
        ctx.fillStyle = '#1A0E24';
        ctx.font = 'bold 18px sans-serif';
        ctx.fillText(field.value, field.x, field.y + 26);
    }
    // Decorative barcode & bottom footer (Main Pass)
    drawBarcode(ctx, 44, 378, 340, 58, `${booking.bookingRef}${flight.flightNumber}${booking.seatCode}`);
    ctx.fillStyle = '#6B7280';
    ctx.font = '12px sans-serif';
    ctx.fillText(`CLASS: ${formatCabinClassName(booking.cabinClass).toUpperCase()}`, 410, 404);
    ctx.fillText(`CALLSIGN: ${flight.callsign}`, 410, 426);
    ctx.fillStyle = '#9CA3AF';
    ctx.font = '11px sans-serif';
    ctx.fillText('SEE THE WORLD DIFFERENTLY', 630, 426);
    // Stub Content (Right of splitX)
    const stubX = splitX + 34;
    ctx.fillStyle = '#6B7280';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('PASSENGER', stubX, 134);
    ctx.fillStyle = '#1A0E24';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(truncateText(ctx, booking.username.toUpperCase(), 272), stubX, 158);
    ctx.fillStyle = '#6B7280';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('ROUTE', stubX, 194);
    ctx.fillStyle = '#8A002A';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(`${flight.depIata} ✈ ${flight.arrIata}`, stubX, 226);
    ctx.fillStyle = '#6B7280';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('CLASS', stubX, 262);
    ctx.fillText('SEAT', stubX + 165, 262);
    ctx.fillStyle = '#1A0E24';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(formatCabinClassName(booking.cabinClass), stubX, 286);
    ctx.fillStyle = '#8A002A';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(booking.seatCode, stubX + 165, 288);
    ctx.fillStyle = '#6B7280';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('TERMINAL', stubX, 326);
    ctx.fillText('CHECK-IN', stubX + 165, 326);
    ctx.fillStyle = '#1A0E24';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(truncateText(ctx, flight.terminal, 140), stubX, 348);
    ctx.fillText(timeStr, stubX + 165, 348);
    drawBarcode(ctx, stubX, 380, 272, 46, `${booking.bookingRef}${booking.userId}`);
    ctx.fillStyle = '#6B7280';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`REF: ${booking.bookingRef}`, stubX, 448);
    ctx.restore();
    // Vertical perforated tear line
    ctx.strokeStyle = '#CFC4D8';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(splitX, 16);
    ctx.lineTo(splitX, height - 16);
    ctx.stroke();
    ctx.setLineDash([]);
    // Top & bottom ticket cutout notches
    ctx.fillStyle = '#1E1B24';
    ctx.beginPath();
    ctx.arc(splitX, 0, 16, 0, Math.PI);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(splitX, height, 16, Math.PI, Math.PI * 2);
    ctx.fill();
    return canvas.toBuffer('image/png');
}
