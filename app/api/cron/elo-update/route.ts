import { EloSyncStatus, Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { syncEloResults } from "@/lib/services/eloSync";

export const maxDuration = 60;

function getLisbonDateTime(date: Date) {
	const parts = new Intl.DateTimeFormat("en-GB", {
		timeZone: "Europe/Lisbon",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		hourCycle: "h23",
	}).formatToParts(date);
	const getPart = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((part) => part.type === type)?.value ?? "";
	return {
		localDate: `${getPart("year")}-${getPart("month")}-${getPart("day")}`,
		hour: Number(getPart("hour")),
	};
}

function isPrismaUniqueError(
	error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
	return (
		error instanceof Prisma.PrismaClientKnownRequestError &&
		error.code === "P2002"
	);
}

async function claimDailyRun(localDate: string): Promise<boolean> {
	const now = new Date();
	try {
		await prisma.eloSyncRun.create({
			data: { localDate, status: EloSyncStatus.RUNNING },
		});
		return true;
	} catch (error) {
		if (!isPrismaUniqueError(error)) throw error;
	}

	const existing = await prisma.eloSyncRun.findUniqueOrThrow({
		where: { localDate },
	});
	if (existing.status === EloSyncStatus.COMPLETED) return false;
	if (
		existing.status === EloSyncStatus.RUNNING &&
		now.getTime() - existing.startedAt.getTime() < 15 * 60 * 1000
	) {
		return false;
	}

	const claim = await prisma.eloSyncRun.updateMany({
		where: {
			localDate,
			status: existing.status,
			startedAt: existing.startedAt,
		},
		data: {
			status: EloSyncStatus.RUNNING,
			startedAt: now,
			completedAt: null,
			error: null,
		},
	});
	return claim.count === 1;
}

export async function GET(request: Request) {
	const secret = process.env.CRON_SECRET;
	if (!secret) {
		return NextResponse.json(
			{ error: "A variável CRON_SECRET não está configurada no servidor." },
			{ status: 500 },
		);
	}
	if (request.headers.get("authorization") !== `Bearer ${secret}`) {
		return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
	}

	const { localDate, hour } = getLisbonDateTime(new Date());
	const outsideWindow = hour !== 3 && hour !== 4;
	if (process.env.NODE_ENV === "production" && outsideWindow) {
		return NextResponse.json({
			skipped: true,
			reason: "A janela de atualização local cobre 03h no inverno e 04h no verão (Europe/Lisbon).",
			localDate,
			localHour: hour,
		});
	}

	try {
		if (!(await claimDailyRun(localDate))) {
			return NextResponse.json({
				skipped: true,
				reason: "A atualização Elo deste dia já foi concluída ou está em curso.",
				localDate,
			});
		}

		try {
			const summary = await syncEloResults();
			await prisma.eloSyncRun.update({
				where: { localDate },
				data: {
					status: EloSyncStatus.COMPLETED,
					completedAt: new Date(),
					processedCount: summary.processedCount,
					duplicateCount: summary.duplicateCount,
					unmatchedCount: summary.unmatchedCount,
					error: null,
				},
			});
			return NextResponse.json({ localDate, ...summary });
		} catch (error) {
			const message =
				error instanceof Error ? error.message : "Erro desconhecido.";
			await prisma.eloSyncRun.update({
				where: { localDate },
				data: {
					status: EloSyncStatus.FAILED,
					completedAt: new Date(),
					error: message.slice(0, 1000),
				},
			});
			throw error;
		}
	} catch (error) {
		console.error("[ELO CRON] Falha na atualização diária:", error);
		return NextResponse.json(
			{
				error:
					error instanceof Error
						? error.message
						: "Não foi possível atualizar o Elo.",
				localDate,
			},
			{ status: 500 },
		);
	}
}
