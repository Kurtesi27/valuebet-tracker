import { NextResponse } from "next/server";
import {
	clearAdminSessionCookie,
	createAdminSessionCookie,
	createAdminSessionToken,
	isAdminAuthConfigured,
	isAdminSession,
	verifyAdminPassword,
} from "@/lib/bankroll-auth";

export async function GET(request: Request) {
	return NextResponse.json({
		configured: isAdminAuthConfigured(),
		isAdmin: isAdminSession(request),
	});
}

export async function POST(request: Request) {
	if (!isAdminAuthConfigured()) {
		return NextResponse.json(
			{ error: "O acesso de administrador ainda não está configurado." },
			{ status: 503 },
		);
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json(
			{ error: "Indica uma palavra-passe válida." },
			{ status: 400 },
		);
	}
	if (
		!body ||
		typeof body !== "object" ||
		!("password" in body) ||
		typeof body.password !== "string" ||
		body.password.length > 1024
	) {
		return NextResponse.json(
			{ error: "Indica uma palavra-passe válida." },
			{ status: 400 },
		);
	}
	if (!verifyAdminPassword(body.password)) {
		return NextResponse.json(
			{ error: "A palavra-passe está incorreta." },
			{ status: 401 },
		);
	}

	const response = NextResponse.json({ success: true });
	response.headers.set(
		"Set-Cookie",
		createAdminSessionCookie(
			createAdminSessionToken(),
			process.env.NODE_ENV === "production",
		),
	);
	return response;
}

export async function DELETE() {
	const response = NextResponse.json({ success: true });
	response.headers.set(
		"Set-Cookie",
		clearAdminSessionCookie(process.env.NODE_ENV === "production"),
	);
	return response;
}
