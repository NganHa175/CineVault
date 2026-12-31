// AdminService facade composing focused domain services under ./admin/
import { adminDashboardService } from "./admin/adminDashboardService";
import { adminEpisodeService } from "./admin/adminEpisodeService";
import { adminFinanceService, type AdminTxDTO } from "./admin/adminFinanceService";
import { adminMovieService } from "./admin/adminMovieService";
import { adminPricingService } from "./admin/adminPricingService";
import { adminSeriesService } from "./admin/adminSeriesService";
import { adminUserService } from "./admin/adminUserService";

export type { AdminTxDTO };

export const AdminService = {
  ...adminDashboardService,
  ...adminMovieService,
  ...adminSeriesService,
  ...adminEpisodeService,
  ...adminPricingService,
  ...adminUserService,
  ...adminFinanceService,
};
