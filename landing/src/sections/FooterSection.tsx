export function FooterSection() {
  return (
    <footer className="bg-navy-950 text-white surface-dark py-10 border-t border-white/15">
      <div className="container-site flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-[14px] leading-[1.6]">
        <div className="flex items-center gap-3">
          <img
            src="/icons/favicon.svg"
            alt=""
            width={28}
            height={28}
            className="w-7 h-7 rounded-[5px] shrink-0"
          />
          <span className="font-head font-bold text-[15px] text-white">
            HPFN, IT Hackathon 2026
          </span>
        </div>

        <p className="text-deg0">
          {"Lõi tìm kiếm phát triển từ thư viện mã nguồn mở "}
          <a
            href="https://github.com/JeroenGar/sparrow"
            target="_blank"
            rel="noopener noreferrer"
            className="underline text-white hover:opacity-80 transition-opacity duration-200"
          >
            Sparrow
          </a>
          {" (MIT)"}
        </p>
      </div>
    </footer>
  )
}
