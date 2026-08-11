import toast from 'react-hot-toast';

export const showSeaSaltToast = (title: string, message: string, icon: string = '✉️') => {
  toast.custom(
    (t) => (
      <div
        className={`${
          t.visible ? 'animate-bounce-in opacity-100 scale-100' : 'opacity-0 scale-95'
        } transition-all duration-300 max-w-sm w-full bg-slate-900/90 backdrop-blur-xl border border-cyan-400/40 shadow-[0_0_25px_rgba(34,211,238,0.35)] rounded-2xl p-3.5 flex items-center gap-3 text-slate-100 pointer-events-auto z-[999999]`}
      >
        <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300 text-lg flex-shrink-0 animate-pulse">
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="text-[11px] font-extrabold text-cyan-300 tracking-wider uppercase flex items-center gap-1.5">
            <span>{title}</span>
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
          </h4>
          <p className="text-xs text-slate-200 mt-0.5 font-medium line-clamp-2">
            {message}
          </p>
        </div>
        <button
          onClick={() => toast.dismiss(t.id)}
          className="text-slate-400 hover:text-white text-xs p-1 rounded-lg hover:bg-white/10 transition cursor-pointer"
        >
          ✕
        </button>
      </div>
    ),
    { duration: 4000, position: 'top-right' }
  );
};
