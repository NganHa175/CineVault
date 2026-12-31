import { prisma } from "../../config/prisma";
import { conflict, notFound } from "../../utils/httpError";
import { invalidateCatalogCaches } from "./adminMediaHelpers";

export const adminPricingService = {
  async getPricing() {
    const [presets, plan] = await Promise.all([
      prisma.pricePreset.findMany({ orderBy: { amount: "asc" } }),
      prisma.premiumPlan.findFirst({
        where: { isActive: true },
        orderBy: { durationDays: "asc" },
      }),
    ]);

    return {
      presets: presets.map((p) => ({
        id: p.id,
        name: p.name,
        amount: p.amount,
        isActive: p.isActive,
      })),
      premiumPrice: plan?.price ?? 99000,
    };
  },

  async createPricePreset(input: { name: string; amount: number }) {
    const activeCount = await prisma.pricePreset.count({
      where: { isActive: true },
    });
    if (activeCount >= 2) {
      throw conflict("Maximum of 2 active price presets reached");
    }

    const created = await prisma.pricePreset.create({
      data: {
        name: input.name.trim(),
        amount: Math.round(input.amount),
        isActive: true,
      },
    });

    return {
      id: created.id,
      name: created.name,
      amount: created.amount,
      isActive: created.isActive,
    };
  },

  async updatePricePreset(id: string, input: { name: string; amount: number }) {
    const existing = await prisma.pricePreset.findUnique({ where: { id } });
    if (!existing) throw notFound("Price preset not found");

    const updated = await prisma.pricePreset.update({
      where: { id },
      data: {
        name: input.name.trim(),
        amount: Math.round(input.amount),
      },
    });
    invalidateCatalogCaches();

    return {
      id: updated.id,
      name: updated.name,
      amount: updated.amount,
      isActive: updated.isActive,
    };
  },

  async deletePricePreset(id: string) {
    const existing = await prisma.pricePreset.findUnique({ where: { id } });
    if (!existing) throw notFound("Price preset not found");

    await prisma.$transaction([
      prisma.movie.updateMany({
        where: { pricePresetId: id },
        data: { pricePresetId: null, customPrice: existing.amount },
      }),
      prisma.series.updateMany({
        where: { defaultPricePresetId: id },
        data: { defaultPricePresetId: null, defaultCustomPrice: existing.amount },
      }),
      prisma.season.updateMany({
        where: { defaultPricePresetId: id },
        data: { defaultPricePresetId: null, defaultCustomPrice: existing.amount },
      }),
      prisma.episode.updateMany({
        where: { pricePresetId: id },
        data: { pricePresetId: null, customPrice: existing.amount },
      }),
      prisma.pricePreset.delete({ where: { id } }),
    ]);
    invalidateCatalogCaches();
  },
};
