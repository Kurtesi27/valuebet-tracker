export const BANKROLL_BET_TYPES = [
	"Simples",
	"Multiplas",
	"Boosted ODD",
	"Desafio Bunde",
] as const;

export function normalizeBetText(value: string): string {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLocaleLowerCase("pt-PT")
		.replace(/\s+/g, " ")
		.trim();
}

export function resolveBetType(value: string): string | undefined {
	const trimmed = value.trim();
	if (
		trimmed.length === 0 ||
		trimmed.length > 80 ||
		/[\u0000-\u001f\u007f]/.test(trimmed)
	) {
		return undefined;
	}

	return (
		BANKROLL_BET_TYPES.find(
			(betType) => normalizeBetText(betType) === normalizeBetText(trimmed),
		) ?? trimmed
	);
}
