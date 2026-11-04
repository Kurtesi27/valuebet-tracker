import { NextResponse } from "next/server";
import {
	getCachedOdds,
	isValidOddsLeague,
	refreshOddsCache,
} from "@/lib/services/oddsApiCache";
import { refreshMatchHistoryCache } from "@/lib/services/matchHistoryCache";
import { ODDS_LEAGUES } from "@/lib/odds-leagues";

export const maxDuration = 60;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET() {
	try {
		const snapshot = await getCachedOdds();
		return NextResponse.json(snapshot);
	} catch (error) {
		console.error("[ODDS] Falha ao ler cache:", error);
		return NextResponse.json(
			{ error: "Não foi possível carregar as odds em cache." },
			{ status: 500 },
		);
	}
}

export async function POST(request: Request) {
	let body: unknown;
	try {
		body = await request.json();
	} catch (error) {
		console.warn("[ODDS] JSON inválido ao pedir atualização:", error);
		return NextResponse.json(
			{ error: "O pedido de atualização não contém JSON válido." },
			{ status: 400 },
		);
	}

	if (
		!isRecord(body) ||
		!Array.isArray(body.leagues) ||
		body.leagues.length === 0 ||
		body.leagues.length > ODDS_LEAGUES.length ||
		!body.leagues.every(isValidOddsLeague)
	) {
		return NextResponse.json(
			{ error: "Selecione pelo menos uma liga válida para atualizar." },
			{ status: 400 },
		);
	}

	const leagueKeys = [...new Set(body.leagues)];
	try {
		const oddsResult = await refreshOddsCache(leagueKeys);
		const historyResult = await refreshMatchHistoryCache(leagueKeys);
		const errors = [...oddsResult.errors, ...historyResult.errors];
		const status =
			errors.length > 0 &&
			oddsResult.refreshedCount === 0 &&
			historyResult.refreshedCount === 0
				? 502
				: 200;
		const snapshot = await getCachedOdds();
		return NextResponse.json(
			{
				snapshot,
				errors,
				refreshedCount: oddsResult.refreshedCount,
				historyRefreshedCount: historyResult.refreshedCount,
			},
			{ status },
		);
	} catch (error) {
		console.error("[ODDS] Falha ao atualizar cache:", error);
		return NextResponse.json(
			{ error: "Não foi possível atualizar as odds neste momento." },
			{ status: 500 },
		);
	}
}
