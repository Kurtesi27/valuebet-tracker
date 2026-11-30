import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/bankroll-auth";
import { prisma } from "@/lib/db";
import {
	findCachedFixture,
	isValidOddsLeague,
} from "@/lib/services/oddsApiCache";
import type { OddsLeagueKey } from "@/lib/odds-leagues";

type Outcome = "home" | "draw" | "away";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAddOddsBetRequest(
	value: unknown,
): value is {
	fixtureId: string;
	leagueKey: OddsLeagueKey;
	outcome: Outcome;
	bookmaker: string;
	odd: number;
	stake: number;
} {
	if (!isRecord(value)) return false;
	return (
		typeof value.fixtureId === "string" &&
		value.fixtureId.length > 0 &&
		value.fixtureId.length <= 300 &&
		isValidOddsLeague(value.leagueKey) &&
		(value.outcome === "home" ||
			value.outcome === "draw" ||
			value.outcome === "away") &&
		typeof value.bookmaker === "string" &&
		value.bookmaker.trim().length > 0 &&
		value.bookmaker.length <= 100 &&
		typeof value.odd === "number" &&
		Number.isFinite(value.odd) &&
		value.odd > 1 &&
		typeof value.stake === "number" &&
		Number.isFinite(value.stake) &&
		value.stake > 0
	);
}

export async function POST(request: Request) {
	const authorizationError = requireAdmin(request);
	if (authorizationError) return authorizationError;

	let body: unknown;
	try {
		body = await request.json();
	} catch (error) {
		console.warn("[BANKROLL] JSON inválido ao adicionar jogo filtrado:", error);
		return NextResponse.json(
			{ error: "Os dados da aposta não são um JSON válido." },
			{ status: 400 },
		);
	}

	if (!isAddOddsBetRequest(body)) {
		return NextResponse.json(
			{
				error:
					"Indique um jogo válido, resultado, casa portuguesa, odd superior a 1 e stake positiva.",
			},
			{ status: 400 },
		);
	}

	try {
		const fixture = await findCachedFixture(body.leagueKey, body.fixtureId);
		if (!fixture) {
			return NextResponse.json(
				{ error: "Este jogo já não existe no cache. Atualize as odds e tente novamente." },
				{ status: 404 },
			);
		}
		const date = new Date(fixture.startsAt);
		if (date.getTime() <= Date.now()) {
			return NextResponse.json(
				{ error: "O jogo já começou e não pode ser adicionado como aposta pendente." },
				{ status: 400 },
			);
		}

		const outcomeLabel = {
			home: "Casa",
			draw: "Empate",
			away: "Fora",
		}[body.outcome];
		const bet = await prisma.betLog.create({
			data: {
				matchId: null,
				date,
				betType: "Simples",
				selection: `${outcomeLabel} - ${fixture.homeTeam} vs ${fixture.awayTeam}`,
				bookmaker: body.bookmaker.trim(),
				odd: body.odd,
				stake: body.stake,
				profit: 0,
				result: "PENDING",
				status: "PENDING",
			},
			select: { id: true },
		});
		return NextResponse.json({ success: true, id: bet.id }, { status: 201 });
	} catch (error) {
		console.error("[BANKROLL] Falha ao guardar jogo filtrado:", error);
		return NextResponse.json(
			{ error: "Não foi possível adicionar o jogo ao registo de apostas." },
			{ status: 500 },
		);
	}
}
