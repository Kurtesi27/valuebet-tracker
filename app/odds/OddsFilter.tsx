"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ODDS_LEAGUES, type OddsLeagueKey } from "@/lib/odds-leagues";
import {
	calculateExpectedValue,
	devigOdds,
} from "@/lib/math/bettingEngine";

type Outcome = "home" | "draw" | "away";
type Criterion = "best" | "average" | "bookmaker";

type Fixture = {
	id: string;
	leagueKey: OddsLeagueKey;
	league: string;
	startsAt: string;
	homeTeam: string;
	awayTeam: string;
	bookmakers: {
		key: string;
		name: string;
		home: number;
		draw: number;
		away: number;
	}[];
};

type CacheSnapshot = {
	fixtures: Fixture[];
	leagues: {
		key: OddsLeagueKey;
		name: string;
		fetchedAt: string | null;
		eventCount: number;
	}[];
};

type Candidate = {
	fixture: Fixture;
	outcome: Outcome;
	odd: number;
	bookmaker: string;
	distance: number;
	pinnacleFairProbability: number | null;
	pinnacleFairOdd: number | null;
	valueVsBest: number | null;
};

const OUTCOMES: { value: Outcome; label: string }[] = [
	{ value: "home", label: "Casa" },
	{ value: "draw", label: "Empate" },
	{ value: "away", label: "Fora" },
];

const dateFormatter = new Intl.DateTimeFormat("pt-PT", {
	dateStyle: "medium",
	timeStyle: "short",
});
const CACHE_TTL_MS = 30 * 60 * 1000;
const oddFormatter = new Intl.NumberFormat("pt-PT", {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});

function getPinnacleComparison(
	fixture: Fixture,
	outcome: Outcome,
): Pick<
	Candidate,
	"pinnacleFairProbability" | "pinnacleFairOdd" | "valueVsBest"
> {
	const pinnacle = fixture.bookmakers.find(({ key, name }) =>
		`${key} ${name}`.toLocaleLowerCase("en").includes("pinnacle"),
	);
	if (!pinnacle) {
		return {
			pinnacleFairProbability: null,
			pinnacleFairOdd: null,
			valueVsBest: null,
		};
	}

	const fair = devigOdds(pinnacle.home, pinnacle.draw, pinnacle.away);
	const probability = {
		home: fair.fairHomeProb,
		draw: fair.fairDrawProb,
		away: fair.fairAwayProb,
	}[outcome];
	const bestOdd = fixture.bookmakers.reduce(
		(best, bookmaker) => Math.max(best, bookmaker[outcome]),
		0,
	);
	if (
		!Number.isFinite(probability) ||
		probability <= 0 ||
		probability >= 1 ||
		bestOdd <= 1
	) {
		return {
			pinnacleFairProbability: null,
			pinnacleFairOdd: null,
			valueVsBest: null,
		};
	}

	return {
		pinnacleFairProbability: probability,
		pinnacleFairOdd: 1 / probability,
		valueVsBest: calculateExpectedValue(bestOdd, probability).expectedValue,
	};
}

function isCacheSnapshot(value: unknown): value is CacheSnapshot {
	if (!value || typeof value !== "object") return false;
	return (
		"fixtures" in value &&
		Array.isArray(value.fixtures) &&
		"leagues" in value &&
		Array.isArray(value.leagues)
	);
}

async function getErrorMessage(response: Response, fallback: string): Promise<string> {
	try {
		const result: unknown = await response.json();
		if (
			result &&
			typeof result === "object" &&
			"error" in result &&
			typeof result.error === "string"
		) {
			return result.error;
		}
	} catch {
		return fallback;
	}
	return fallback;
}

export default function OddsFilter() {
	const [snapshot, setSnapshot] = useState<CacheSnapshot | null>(null);
	const [selectedLeagues, setSelectedLeagues] = useState<OddsLeagueKey[]>(
		ODDS_LEAGUES.map((league) => league.key),
	);
	const [outcome, setOutcome] = useState<Outcome>("home");
	const [targetOdd, setTargetOdd] = useState("1.40");
	const [tolerance, setTolerance] = useState("0.05");
	const [resultLimit, setResultLimit] = useState("5");
	const [criterion, setCriterion] = useState<Criterion>("best");
	const [specificBookmaker, setSpecificBookmaker] = useState("");
	const [loading, setLoading] = useState(true);
	const [refreshing, setRefreshing] = useState(false);
	const [pageError, setPageError] = useState("");
	const [refreshMessage, setRefreshMessage] = useState("");
	const [refreshError, setRefreshError] = useState("");
	const [selectedCandidate, setSelectedCandidate] = useState<Candidate | null>(null);
	const [realBookmaker, setRealBookmaker] = useState("Betano");
	const [realOdd, setRealOdd] = useState("");
	const [stake, setStake] = useState("");
	const [addingBet, setAddingBet] = useState(false);
	const [addMessage, setAddMessage] = useState("");
	const [addError, setAddError] = useState("");
	const [currentTime, setCurrentTime] = useState(0);

	useEffect(() => {
		const controller = new AbortController();
		async function loadCache() {
			try {
				const response = await fetch("/api/odds", { signal: controller.signal });
				if (!response.ok) {
					throw new Error(
						await getErrorMessage(response, "Não foi possível carregar o cache de odds."),
					);
				}
				const result: unknown = await response.json();
				if (!isCacheSnapshot(result)) {
					throw new Error("A resposta do cache veio num formato inválido.");
				}
				setCurrentTime(Date.now());
				setSnapshot(result);
				setPageError("");
			} catch (error) {
				if (error instanceof DOMException && error.name === "AbortError") return;
				setPageError(
					error instanceof Error
						? error.message
						: "Ocorreu um erro ao carregar o cache de odds.",
				);
			} finally {
				if (!controller.signal.aborted) setLoading(false);
			}
		}
		void loadCache();
		return () => controller.abort();
	}, []);

	useEffect(() => {
		const interval = window.setInterval(() => setCurrentTime(Date.now()), 60_000);
		return () => window.clearInterval(interval);
	}, []);

	const bookmakerOptions = useMemo(() => {
		const names = new Set<string>();
		for (const fixture of snapshot?.fixtures ?? []) {
			if (!selectedLeagues.includes(fixture.leagueKey)) continue;
			for (const bookmaker of fixture.bookmakers) names.add(bookmaker.name);
		}
		return [...names].sort((first, second) => first.localeCompare(second, "pt-PT"));
	}, [selectedLeagues, snapshot]);

	const numericTarget = Number(targetOdd);
	const numericTolerance = Number(tolerance);
	const numericLimit = Number(resultLimit);
	const validFilters =
		Number.isFinite(numericTarget) &&
		numericTarget > 1 &&
		Number.isFinite(numericTolerance) &&
		numericTolerance >= 0 &&
		Number.isInteger(numericLimit) &&
		numericLimit > 0 &&
		numericLimit <= 50;

	const candidates = useMemo(() => {
		if (!snapshot || !validFilters) return [];
		const matches: Candidate[] = [];

		for (const fixture of snapshot.fixtures) {
			const leagueCache = snapshot.leagues.find(
				(league) => league.key === fixture.leagueKey,
			);
			if (
				!selectedLeagues.includes(fixture.leagueKey) ||
				!leagueCache?.fetchedAt ||
				currentTime - new Date(leagueCache.fetchedAt).getTime() >= CACHE_TTL_MS ||
				new Date(fixture.startsAt).getTime() <= currentTime
			) {
				continue;
			}
			const available = fixture.bookmakers.flatMap((bookmaker) => {
				const price = bookmaker[outcome];
				return Number.isFinite(price) && price > 1
					? [{ price, name: bookmaker.name }]
					: [];
			});
			let odd: number;
			let bookmaker: string;

			if (criterion === "best") {
				const best = available.reduce<{ price: number; name: string } | null>(
					(currentBest, entry) =>
						!currentBest || entry.price > currentBest.price ? entry : currentBest,
					null,
				);
				if (!best) continue;
				odd = best.price;
				bookmaker = best.name;
			} else if (criterion === "average") {
				if (available.length === 0) continue;
				odd =
					available.reduce((total, entry) => total + entry.price, 0) /
					available.length;
				bookmaker = `Média de ${available.length} casas: ${available
					.map((entry) => entry.name)
					.join(", ")}`;
			} else {
				const selected = available.find(
					(entry) =>
						entry.name.toLocaleLowerCase("pt-PT") ===
						specificBookmaker.toLocaleLowerCase("pt-PT"),
				);
				if (!selected) continue;
				odd = selected.price;
				bookmaker = selected.name;
			}

			const distance = Math.abs(odd - numericTarget);
			if (distance <= numericTolerance) {
				matches.push({
					fixture,
					outcome,
					odd,
					bookmaker,
					distance,
					...getPinnacleComparison(fixture, outcome),
				});
			}
		}

		return matches
			.sort(
				(first, second) =>
					first.distance - second.distance ||
					first.fixture.startsAt.localeCompare(second.fixture.startsAt),
			)
			.slice(0, numericLimit);
	}, [
		criterion,
		numericTarget,
		numericTolerance,
		numericLimit,
		outcome,
		specificBookmaker,
		selectedLeagues,
		snapshot,
		validFilters,
		currentTime,
	]);

	async function handleRefresh() {
		if (selectedLeagues.length === 0) {
			setRefreshError("Selecione pelo menos uma liga para atualizar.");
			setRefreshMessage("");
			return;
		}

		setRefreshing(true);
		setRefreshError("");
		setRefreshMessage("");
		try {
			const response = await fetch("/api/odds", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ leagues: selectedLeagues }),
			});
			const result: unknown = await response.json();
			if (
				result &&
				typeof result === "object" &&
				"snapshot" in result &&
				isCacheSnapshot(result.snapshot)
			) {
				setCurrentTime(Date.now());
				setSnapshot(result.snapshot);
				const errors =
					"errors" in result && Array.isArray(result.errors)
						? result.errors.filter(
								(message): message is string => typeof message === "string",
							)
						: [];
				const refreshedCount =
					"refreshedCount" in result &&
					typeof result.refreshedCount === "number"
						? result.refreshedCount
						: 0;
				if (errors.length > 0) {
					setRefreshError(errors.join(" "));
					if (response.ok) {
						setRefreshMessage(
							refreshedCount > 0
								? "Algumas ligas foram atualizadas; outras falharam."
								: "Os dados em cache foram mantidos; a atualização falhou.",
						);
					}
				} else if (!response.ok) {
					setRefreshError(
						await getErrorMessage(response, "Não foi possível atualizar as odds."),
					);
				} else if (refreshedCount === 0) {
					setRefreshMessage(
						"Os caches selecionados ainda estão dentro dos 30 minutos; não foi feito novo pedido à API.",
					);
				} else {
					setRefreshMessage(
						`${refreshedCount} ${refreshedCount === 1 ? "liga atualizada" : "ligas atualizadas"}. As odds ficam guardadas durante 30 minutos.`,
					);
				}
			} else if (!response.ok) {
				throw new Error(
					await getErrorMessage(response, "Não foi possível atualizar as odds."),
				);
			} else {
				throw new Error("A resposta da atualização veio num formato inválido.");
			}
		} catch (error) {
			setRefreshError(
				error instanceof Error
					? error.message
					: "Ocorreu um erro ao atualizar as odds.",
			);
		} finally {
			setRefreshing(false);
		}
	}

	function startAddingBet(candidate: Candidate) {
		setSelectedCandidate(candidate);
		setRealOdd(candidate.odd.toFixed(2));
		setRealBookmaker("Betano");
		setStake("");
		setAddMessage("");
		setAddError("");
	}

	async function handleAddBet(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!selectedCandidate) return;
		setAddingBet(true);
		setAddError("");
		setAddMessage("");
		try {
			const response = await fetch("/api/bankroll/from-odds", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					fixtureId: selectedCandidate.fixture.id,
					leagueKey: selectedCandidate.fixture.leagueKey,
					outcome: selectedCandidate.outcome,
					bookmaker: realBookmaker,
					odd: Number(realOdd),
					stake: Number(stake),
				}),
			});
			if (!response.ok) {
				throw new Error(
					await getErrorMessage(response, "Não foi possível adicionar a aposta."),
				);
			}
			setSelectedCandidate(null);
			setAddMessage("Aposta pendente adicionada ao registo.");
		} catch (error) {
			setAddError(
				error instanceof Error
					? error.message
					: "Ocorreu um erro ao adicionar a aposta.",
			);
		} finally {
			setAddingBet(false);
		}
	}

	function toggleLeague(leagueKey: OddsLeagueKey) {
		setSelectedLeagues((current) =>
			current.includes(leagueKey)
				? current.filter((key) => key !== leagueKey)
				: [...current, leagueKey],
		);
	}

	const lastUpdated = snapshot?.leagues.reduce<string | null>((latest, league) => {
		if (!league.fetchedAt) return latest;
		return !latest || league.fetchedAt > latest ? league.fetchedAt : latest;
	}, null);
	const selectedLeagueCache = (snapshot?.leagues ?? []).filter((league) =>
		selectedLeagues.includes(league.key),
	);
	const hasFreshSelectedCache = selectedLeagueCache.some(
		(league) =>
			league.fetchedAt &&
			currentTime - new Date(league.fetchedAt).getTime() < CACHE_TTL_MS,
	);
	const hasFreshSelectedEvents = selectedLeagueCache.some(
		(league) =>
			league.eventCount > 0 &&
			league.fetchedAt &&
			currentTime - new Date(league.fetchedAt).getTime() < CACHE_TTL_MS,
	);

	return (
		<div className="min-h-screen">
			<header className="dashboard-header text-white">
				<div className="mx-auto flex max-w-7xl flex-col gap-5 px-5 py-6 sm:px-8 lg:flex-row lg:items-center lg:justify-between lg:px-10">
					<div className="flex items-center gap-4">
						<div className="brand-mark" aria-hidden="true">VB</div>
						<div>
							<p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-300">
								Quant Lab / 03
							</p>
							<h1 className="text-2xl font-semibold leading-tight sm:text-3xl">
								Filtro de Odds
							</h1>
							<p className="mt-1 text-sm text-emerald-50/70">
								Encontre jogos 1X2 perto da odd que procura.
							</p>
						</div>
					</div>
					<div className="flex flex-col gap-3 sm:flex-row">
						<Link
							href="/"
							className="inline-flex h-11 items-center justify-center rounded-md border border-white/25 px-4 text-sm font-semibold text-emerald-50 transition-colors hover:bg-white/10"
						>
							ValueBet Engine
						</Link>
						<Link
							href="/bankroll"
							className="inline-flex h-11 items-center justify-center rounded-md bg-emerald-400 px-4 text-sm font-semibold text-[#10251a] transition-colors hover:bg-emerald-300"
						>
							Banca &amp; Apostas
						</Link>
					</div>
				</div>
			</header>

			<main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-5 pb-12 pt-8 sm:px-8 lg:px-10">
				<section className="rounded-xl border border-[var(--line)] bg-white p-5 shadow-sm sm:p-6">
					<div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
						<div>
							<h2 className="text-lg font-semibold">Critérios de pesquisa</h2>
							<p className="mt-1 text-sm text-[var(--muted)]">
								Alterar filtros não consulta a API; os resultados são calculados no browser a partir do cache.
							</p>
						</div>
						<button
							type="button"
							onClick={handleRefresh}
							disabled={refreshing || loading}
							className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-emerald-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-600 disabled:cursor-wait disabled:opacity-60"
						>
							{refreshing ? "A atualizar..." : "Atualizar odds selecionadas"}
						</button>
					</div>

					<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						<label className="grid gap-1.5 text-sm font-medium">
							Odd alvo
							<input
								type="number"
								min="1.01"
								step="0.01"
								value={targetOdd}
								onChange={(event) => setTargetOdd(event.target.value)}
								className="h-10 rounded-md border border-[var(--line-strong)] px-3 font-normal"
							/>
						</label>
						<label className="grid gap-1.5 text-sm font-medium">
							Tolerância (±)
							<input
								type="number"
								min="0"
								step="0.01"
								value={tolerance}
								onChange={(event) => setTolerance(event.target.value)}
								className="h-10 rounded-md border border-[var(--line-strong)] px-3 font-normal"
							/>
						</label>
						<label className="grid gap-1.5 text-sm font-medium">
							Número de jogos
							<input
								type="number"
								min="1"
								max="50"
								step="1"
								value={resultLimit}
								onChange={(event) => setResultLimit(event.target.value)}
								className="h-10 rounded-md border border-[var(--line-strong)] px-3 font-normal"
							/>
						</label>
						<label className="grid gap-1.5 text-sm font-medium">
							Resultado 1X2
							<select
								value={outcome}
								onChange={(event) => setOutcome(event.target.value as Outcome)}
								className="h-10 rounded-md border border-[var(--line-strong)] bg-white px-3 font-normal"
							>
								{OUTCOMES.map((item) => (
									<option key={item.value} value={item.value}>{item.label}</option>
								))}
							</select>
						</label>
					</div>

					<div className="mt-4 grid gap-4 lg:grid-cols-2">
						<fieldset className="grid gap-2">
							<legend className="mb-1 text-sm font-medium">Critério de odd</legend>
							<div className="flex flex-wrap gap-2">
								{[
									{ value: "best", label: "Melhor odd" },
									{ value: "average", label: "Média das casas" },
									{ value: "bookmaker", label: "Casa específica" },
								].map((item) => (
									<label
										key={item.value}
										className="flex cursor-pointer items-center gap-2 rounded-md border border-[var(--line)] px-3 py-2 text-sm"
									>
										<input
											type="radio"
											name="odds-criterion"
											value={item.value}
											checked={criterion === item.value}
											onChange={() => setCriterion(item.value as Criterion)}
										/>
										{item.label}
									</label>
								))}
							</div>
							{criterion === "bookmaker" && (
								<label className="grid max-w-md gap-1.5 text-sm font-medium">
									Casa de apostas
									<select
										value={specificBookmaker}
										onChange={(event) => setSpecificBookmaker(event.target.value)}
										className="h-10 rounded-md border border-[var(--line-strong)] bg-white px-3 font-normal"
									>
										<option value="">Escolha uma casa</option>
										{bookmakerOptions.map((name) => (
											<option key={name} value={name}>{name}</option>
										))}
									</select>
								</label>
							)}
						</fieldset>

						<fieldset className="grid gap-2">
							<legend className="mb-1 text-sm font-medium">
								Ligas ({selectedLeagues.length}/{ODDS_LEAGUES.length})
							</legend>
							<div className="mb-1 flex gap-2">
								<button
									type="button"
									onClick={() => setSelectedLeagues(ODDS_LEAGUES.map((league) => league.key))}
									className="text-xs font-semibold text-[var(--accent-strong)] hover:underline"
								>
									Selecionar todas
								</button>
								<button
									type="button"
									onClick={() => setSelectedLeagues([])}
									className="text-xs font-semibold text-[var(--accent-strong)] hover:underline"
								>
									Limpar seleção
								</button>
							</div>
							<div className="grid gap-2 sm:grid-cols-2">
								{ODDS_LEAGUES.map((league) => (
									<label key={league.key} className="flex items-start gap-2 text-sm">
										<input
											type="checkbox"
											checked={selectedLeagues.includes(league.key)}
											onChange={() => toggleLeague(league.key)}
											className="mt-0.5 accent-[var(--accent-strong)]"
										/>
										<span className="flex flex-wrap gap-x-1">
											<span>{league.name}</span>
											<span className="text-xs text-[var(--muted)]">
												{(() => {
													const cached = snapshot?.leagues.find(
														(item) => item.key === league.key,
													);
													if (!cached?.fetchedAt) return "· sem cache";
													const isFresh =
														currentTime - new Date(cached.fetchedAt).getTime() <
														CACHE_TTL_MS;
													return `· ${cached.eventCount} jogos${isFresh ? "" : " · cache expirado"}`;
												})()}
											</span>
										</span>
									</label>
								))}
							</div>
						</fieldset>
					</div>

					{!validFilters && (
						<p className="mt-4 text-sm text-rose-700" role="alert">
							Indique uma odd alvo superior a 1, tolerância não negativa e um número de jogos entre 1 e 50.
						</p>
					)}
					{pageError && <p className="mt-4 text-sm text-rose-700" role="alert">{pageError}</p>}
					{refreshError && <p className="mt-4 text-sm text-rose-700" role="alert">{refreshError}</p>}
					{refreshMessage && <p className="mt-4 text-sm text-[var(--accent-strong)]" role="status">{refreshMessage}</p>}
					{lastUpdated && (
						<p className="mt-3 text-xs text-[var(--muted)]">
							Cache mais recente: {dateFormatter.format(new Date(lastUpdated))}. Cada atualização consulta apenas as ligas selecionadas cujo cache tenha mais de 30 minutos.
						</p>
					)}
				</section>

				<section className="space-y-4">
					<div className="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--line)] pb-3">
						<div>
							<p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--accent-strong)]">
								Mercado h2h / 1X2
							</p>
							<h2 className="mt-1 text-xl font-semibold">Jogos mais próximos da odd alvo</h2>
						</div>
						<p className="text-sm text-[var(--muted)]">
							{candidates.length} {candidates.length === 1 ? "jogo encontrado" : "jogos encontrados"}
						</p>
					</div>

					{loading ? (
						<p className="rounded-xl border border-[var(--line)] bg-white p-6 text-sm text-[var(--muted)]">
							A carregar odds guardadas...
						</p>
					) : pageError ? null : candidates.length === 0 ? (
						<div className="rounded-xl border border-[var(--line)] bg-white p-6 text-sm text-[var(--muted)]">
							{selectedLeagues.length === 0
								? "Selecione pelo menos uma liga para pesquisar."
							: !hasFreshSelectedCache
								? "Não há cache recente para as ligas selecionadas. Clique em “Atualizar odds selecionadas” para carregar dados atualizados."
								: !hasFreshSelectedEvents
											? "A API não devolveu jogos nas ligas com cache recente. Pode atualizar novamente quando o cache de 30 minutos expirar."
											: "Não há jogos futuros dentro destes critérios. Ajuste os filtros ou atualize as ligas selecionadas."}
						</div>
					) : (
						<div className="grid gap-4">
							{candidates.map((candidate) => (
								<article
									key={candidate.fixture.id}
									className="match-card rounded-xl border border-[var(--line)] bg-white p-5 shadow-sm"
								>
									<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
										<div className="min-w-0">
											<p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--accent-strong)]">
												{candidate.fixture.league}
											</p>
											<h3 className="mt-2 text-lg font-semibold">
												{candidate.fixture.homeTeam} <span className="text-[var(--muted)]">vs</span> {candidate.fixture.awayTeam}
											</h3>
											<p className="mt-1 text-sm text-[var(--muted)]">
												{dateFormatter.format(new Date(candidate.fixture.startsAt))}
											</p>
										</div>
										<div className="flex flex-wrap items-center gap-4 sm:justify-end">
											<div>
												<p className="text-xs text-[var(--muted)]">Odd {OUTCOMES.find((item) => item.value === outcome)?.label}</p>
												<p className="font-mono text-2xl font-semibold tabular-nums">
													{oddFormatter.format(candidate.odd)}
												</p>
											</div>
											<div>
												<p className="text-xs text-[var(--muted)]">Casa/API</p>
												<p className="max-w-48 text-sm font-medium">{candidate.bookmaker}</p>
											</div>
											<div>
												<p className="text-xs text-[var(--muted)]">Distância</p>
												<p className="font-mono text-sm font-medium">
													±{oddFormatter.format(candidate.distance)}
												</p>
											</div>
											<div>
												<p className="text-xs text-[var(--muted)]">Pinnacle justo</p>
												<p className="font-mono text-sm font-medium">
													{candidate.pinnacleFairProbability === null ||
													candidate.pinnacleFairOdd === null
														? "—"
														: `${(candidate.pinnacleFairProbability * 100).toLocaleString("pt-PT", { maximumFractionDigits: 2 })}% · ${oddFormatter.format(candidate.pinnacleFairOdd)}`}
												</p>
											</div>
											<div>
												<p className="text-xs text-[var(--muted)]">EV vs melhor odd</p>
												<p
													className={`font-mono text-sm font-semibold ${
														candidate.valueVsBest === null
															? "text-[var(--muted)]"
															: candidate.valueVsBest > 0
																? "text-[var(--accent-strong)]"
																: "text-rose-700"
													}`}
												>
													{candidate.valueVsBest === null
														? "—"
														: `${candidate.valueVsBest > 0 ? "+" : ""}${(candidate.valueVsBest * 100).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`}
												</p>
											</div>
											<button
												type="button"
												onClick={() => startAddingBet(candidate)}
												className="inline-flex h-10 items-center justify-center rounded-md bg-[var(--accent)] px-3 text-sm font-semibold text-[#10251a] transition-colors hover:bg-emerald-400"
											>
												Adicionar à banca
											</button>
										</div>
									</div>
									{selectedCandidate?.fixture.id === candidate.fixture.id && (
										<form
											onSubmit={handleAddBet}
											className="mt-5 grid gap-3 border-t border-[var(--line)] pt-4 sm:grid-cols-4 sm:items-end"
										>
											<p className="text-sm text-[var(--muted)] sm:col-span-4">
												Seleção: {OUTCOMES.find((item) => item.value === selectedCandidate.outcome)?.label} · odd de referência {oddFormatter.format(selectedCandidate.odd)}
											</p>
											<label className="grid gap-1 text-sm font-medium">
												Casa portuguesa
												<input
													required
													maxLength={100}
													value={realBookmaker}
													onChange={(event) => setRealBookmaker(event.target.value)}
													className="h-10 rounded-md border border-[var(--line-strong)] px-3 font-normal"
												/>
											</label>
											<label className="grid gap-1 text-sm font-medium">
												Odd real
												<input
													required
													type="number"
													min="1.01"
													step="0.01"
													value={realOdd}
													onChange={(event) => setRealOdd(event.target.value)}
													className="h-10 rounded-md border border-[var(--line-strong)] px-3 font-normal"
												/>
											</label>
											<label className="grid gap-1 text-sm font-medium">
												Stake (€)
												<input
													required
													type="number"
													min="0.01"
													step="0.01"
													value={stake}
													onChange={(event) => setStake(event.target.value)}
													className="h-10 rounded-md border border-[var(--line-strong)] px-3 font-normal"
												/>
											</label>
											<div className="flex gap-2">
												<button
													type="submit"
													disabled={addingBet}
													className="inline-flex h-10 flex-1 items-center justify-center rounded-md bg-emerald-500 px-3 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-60"
												>
													{addingBet ? "A guardar..." : "Guardar pendente"}
												</button>
												<button
													type="button"
													onClick={() => setSelectedCandidate(null)}
													className="inline-flex h-10 items-center justify-center rounded-md border border-[var(--line)] px-3 text-sm font-medium hover:bg-[var(--surface-muted)]"
												>
													Cancelar
												</button>
											</div>
											{addError && <p className="text-sm text-rose-700 sm:col-span-4" role="alert">{addError}</p>}
										</form>
									)}
								</article>
							))}
						</div>
					)}
					{addMessage && <p className="text-sm text-[var(--accent-strong)]" role="status">{addMessage}</p>}
				</section>
			</main>
		</div>
	);
}
