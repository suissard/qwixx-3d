export interface ToastBannerProps {
  message: string;
  visible: boolean;
}

export function ToastBanner({ message, visible }: ToastBannerProps) {
  return (
    <div
      id="toast-banner"
      className={`fixed safe-top-float left-1/2 -translate-x-1/2 z-[90] pointer-events-none transition-all duration-300 ${
        visible ? 'opacity-100 scale-100' : 'opacity-0 scale-90'
      }`}
    >
      <div
        id="toast-content"
        className="px-4 py-2 rounded-full font-display font-bold text-xs sm:text-sm shadow-2xl border border-white/25 backdrop-blur-md bg-slate-900/95 text-white whitespace-nowrap"
      >
        {message}
      </div>
    </div>
  );
}
