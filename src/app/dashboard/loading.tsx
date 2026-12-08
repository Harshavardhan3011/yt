export default function DashboardLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="space-y-2">
        <div className="h-3 w-28 rounded-full bg-panel-2" />
        <div className="h-10 w-64 rounded-xl bg-panel-2" />
        <div className="h-4 w-96 max-w-full rounded-lg bg-panel-2" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="card h-28 bg-panel/60 p-4" />
        ))}
      </div>
      <div className="card h-72 bg-panel/60 p-6" />
    </div>
  );
}
