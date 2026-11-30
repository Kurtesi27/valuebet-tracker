import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const BANKROLL_SESSION_COOKIE = "valuebet_admin_session";
export const BANKROLL_SESSION_MAX_AGE = 60 * 60 * 24 * 7;

type AuthConfiguration = {
	password: string;
	secret: string;
};

function getAuthConfiguration(): AuthConfiguration | null {
	const password = process.env.BANKROLL_ADMIN_PASSWORD;
	const secret = process.env.BANKROLL_SESSION_SECRET;
	if (!password || password.length < 12 || !secret || secret.length < 32) {
		return null;
	}
	return { password, secret };
}

function signExpiry(expiry: string, secret: string): string {
	return createHmac("sha256", secret).update(expiry).digest("hex");
}

function safeEqual(first: Buffer, second: Buffer): boolean {
	return first.length === second.length && timingSafeEqual(first, second);
}

export function isAdminSession(request: Request, now = Date.now()): boolean {
	const configuration = getAuthConfiguration();
	if (!configuration) return false;

	const cookie = request.headers
		.get("cookie")
		?.split(";")
		.map((part) => part.trim())
		.find((part) => part.startsWith(`${BANKROLL_SESSION_COOKIE}=`));
	const token = cookie?.slice(BANKROLL_SESSION_COOKIE.length + 1);
	const match = token?.match(/^(\d{10})\.([a-f0-9]{64})$/);
	if (!match) return false;

	const [, expiry, signature] = match;
	if (Number(expiry) <= Math.floor(now / 1000)) return false;
	return safeEqual(
		Buffer.from(signature, "hex"),
		Buffer.from(signExpiry(expiry, configuration.secret), "hex"),
	);
}

export function createAdminSessionToken(now = Date.now()): string {
	const configuration = getAuthConfiguration();
	if (!configuration) {
		throw new Error("A configuração de acesso à banca não é válida.");
	}
	const expiry = String(Math.floor(now / 1000) + BANKROLL_SESSION_MAX_AGE);
	return `${expiry}.${signExpiry(expiry, configuration.secret)}`;
}

export function verifyAdminPassword(value: string): boolean {
	const configuration = getAuthConfiguration();
	if (!configuration) return false;
	const provided = createHash("sha256").update(value).digest();
	const expected = createHash("sha256")
		.update(configuration.password)
		.digest();
	return timingSafeEqual(provided, expected);
}

export function isAdminAuthConfigured(): boolean {
	return getAuthConfiguration() !== null;
}

export function requireAdmin(request: Request): NextResponse | null {
	if (!isAdminAuthConfigured()) {
		return NextResponse.json(
			{ error: "O acesso de administrador ainda não está configurado." },
			{ status: 503 },
		);
	}
	if (!isAdminSession(request)) {
		return NextResponse.json(
			{ error: "Inicia sessão de administrador para alterar a banca." },
			{ status: 401 },
		);
	}

	const origin = request.headers.get("origin");
	const requestOrigin = new URL(request.url).origin;
	if (
		(origin && origin !== requestOrigin) ||
		request.headers.get("sec-fetch-site") === "cross-site"
	) {
		return NextResponse.json(
			{ error: "Pedido de origem não autorizada." },
			{ status: 403 },
		);
	}
	return null;
}

export function createAdminSessionCookie(token: string, secure: boolean): string {
	return `${BANKROLL_SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${BANKROLL_SESSION_MAX_AGE}${secure ? "; Secure" : ""}`;
}

export function clearAdminSessionCookie(secure: boolean): string {
	return `${BANKROLL_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}
