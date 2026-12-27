import type { ComponentType } from "react";
import { Users, Film, Crown, Receipt, TrendingUp, Tv } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
} from "recharts";
import { AdminDashboardSkeleton } from "@/components/ui/Skeleton";
import { getAdminDashboard } from "@/services/adminService";

function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  color = "primary",
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  value: string | number;
  sub?: string;
  color?: string;
}) {
  const colors: Record<string, string> = {
    primary: "bg-primary/10 text-primary border-primary/20",
    amber: "bg-amber-900/30 text-amber-400 border-amber-700/30",
    emerald: "bg-emerald-900/30 text-emerald-400 border-emerald-700/30",
    blue: "bg-blue-900/30 text-blue-400 border-blue-700/30",
  };
  return (
    <div className="p-5 rounded-2xl border border-border bg-card">
      <div
        className={`w-10 h-10 rounded-xl border flex items-center justify-center mb-3 ${colors[color]}`}
      >
        <Icon className="w-5 h-5" />
      </div>
      <p className="text-muted-foreground text-xs mb-1">{label}</p>
      <p className="text-2xl font-black text-foreground">{value}</p>
      {sub && <p className="text-muted-foreground text-xs mt-0.5">{sub}</p>}
    </div>
  );
}

export default function AdminDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "dashboard"],
    queryFn: getAdminDashboard,
  });

  if (isLoading || !data) {
    return <AdminDashboardSkeleton />;
  }

  const premPct =
    data.totalUsers > 0
      ? Math.round((data.premiumUsers / data.totalUsers) * 100)
      : 0;

  return (
    <div>
      <h1 className="text-2xl font-bold text-foreground mb-6">Dashboard</h1>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <StatCard
          icon={Users}
          label="Total Users"
          value={data.totalUsers}
          color="blue"
        />
        <StatCard
          icon={Crown}
          label="Premium Users"
          value={data.premiumUsers}
          sub={`${premPct}% of users`}
          color="amber"
        />
        <StatCard icon={Film} label="Movies" value={data.totalMovies} />
        <StatCard
          icon={Tv}
          label="TV Series"
          value={data.totalSeries}
          sub={`${data.totalEpisodes} episodes`}
          color="emerald"
        />
        <StatCard
          icon={Receipt}
          label="Transactions"
          value={data.totalTransactions}
        />
        <StatCard
          icon={TrendingUp}
          label="Total Revenue"
          value={`${(data.totalRevenue / 1000).toFixed(0)}K VND`}
          sub={
            data.totalTopUps !== undefined
              ? `Unlocks & Premium · Top-ups: ${(data.totalTopUps / 1000).toFixed(0)}K`
              : "Unlocks & Premium"
          }
          color="emerald"
        />
      </div>

      <div className="grid md:grid-cols-2 gap-6 mb-8">
        {/* Revenue chart */}
        <div className="p-6 rounded-2xl border border-border bg-card">
          <h2 className="text-base font-bold text-foreground mb-4">
            Monthly Revenue (VND)
          </h2>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={data.revenueData}>
              <XAxis
                dataKey="month"
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => `${v / 1000}K`}
              />
              <Tooltip
                formatter={(v) => [
                  `${Number(v).toLocaleString("vi-VN")} VND`,
                  "Revenue",
                ]}
                contentStyle={{
                  background: "var(--card)",
                  border: "1px solid var(--border)",
                  borderRadius: 12,
                  fontSize: 12,
                }}
              />
              <Line
                type="monotone"
                dataKey="revenue"
                stroke="var(--primary)"
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 4, fill: "var(--primary)" }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Top movies */}
        <div className="p-6 rounded-2xl border border-border bg-card">
          <h2 className="text-base font-bold text-foreground mb-4">
            Most Unlocked Movies
          </h2>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={data.topMovies} layout="vertical">
              <XAxis
                type="number"
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="title"
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
                width={110}
              />
              <Tooltip
                contentStyle={{
                  background: "var(--card)",
                  border: "1px solid var(--border)",
                  borderRadius: 12,
                  fontSize: 12,
                }}
              />
              <Bar
                dataKey="unlocks"
                fill="var(--primary)"
                radius={[0, 6, 6, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Recent transactions */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="px-6 py-4 border-b border-border">
          <h2 className="text-base font-bold text-foreground">
            Recent Transactions
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                {["ID", "User", "Type", "Amount", "Status", "Date"].map((h) => (
                  <th
                    key={h}
                    className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.recentTransactions.map((tx) => (
                <tr
                  key={tx.id}
                  className="border-b border-border/50 hover:bg-muted/20"
                >
                  <td className="px-4 py-3 text-muted-foreground font-mono text-xs">
                    {tx.id.slice(0, 8)}
                  </td>
                  <td className="px-4 py-3 text-foreground">
                    {tx.userName ?? tx.userId}
                  </td>
                  <td className="px-4 py-3 text-foreground capitalize">
                    {tx.type.replace(/_/g, " ").toLowerCase()}
                  </td>
                  <td
                    className={`px-4 py-3 font-semibold ${
                      tx.amount > 0 ? "text-emerald-400" : "text-red-400"
                    }`}
                  >
                    {tx.amount > 0 ? "+" : ""}
                    {tx.amount.toLocaleString("vi-VN")} VND
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                        tx.status === "COMPLETED"
                          ? "bg-emerald-900/40 text-emerald-400"
                          : tx.status === "FAILED"
                            ? "bg-red-900/40 text-red-400"
                            : "bg-amber-900/40 text-amber-400"
                      }`}
                    >
                      {tx.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground text-xs">
                    {new Date(tx.createdAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
