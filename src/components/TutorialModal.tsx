import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FastForward,
  MessageSquareQuote,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

import { GamepadStatus, getGamepadGlyphs } from '../game/gamepad';

interface TutorialModalProps {
  nickname: string;
  gamepadStatus?: GamepadStatus;
  onClose: () => void;
}

interface TutorialStep {
  title: string;
  mood: string;
  quip: string;
  speech: string;
  bullets: string[];
}

function buildSteps(nickname: string, gamepadStatus?: GamepadStatus): TutorialStep[] {
  const driver = nickname.trim() || 'Młody Kierowco';
  const usePad = Boolean(gamepadStatus?.connected);
  const g = getGamepadGlyphs(gamepadStatus?.brand === 'playstation' ? 'playstation' : 'xbox');
  const transKey = usePad ? g.transmission : 'T';
  const camKey = usePad ? g.camera : 'V';
  const shiftUpKey = usePad ? g.shiftUp : 'Shift / E';
  const shiftDownKey = usePad ? g.shiftDown : 'Ctrl / Q';
  const clutchKey = usePad ? g.clutch : 'C / Z';
  const handbrakeKey = usePad ? g.handbrake : 'Spacja';
  const throttleKey = usePad ? g.throttle : 'Gaz';
  const steerKey = usePad ? g.steer : 'Skręt';
  return [
    {
      title: 'Witaj w Eternite Racing!',
      mood: 'Powitanie na placu manewrowym',
      quip: `„No ${driver}, wsiadaj! Zobaczmy, jak trzymasz apex!”`,
      speech: `Cześć ${driver}! Nazywam się Marek Woch i jestem Twoim instruktorem w Eternite Racing. Masz tu 46 maszyn — od Malucha 126p, Fabii HTP i Passata B5 po Audi R8, Suprę MK4, Veyrona i Betoniarkę W16 2500 KM. W Garażu wymienisz nawet cały silnik (swap) i zamontujesz części dopasowane do jego klasy!`,
      bullets: [
        'Kampania: zdobywasz PLN i XP, kupujesz fury, swapujesz silniki i wspinasz się po 8 poziomach trudności na 8 torach.',
        'Sandbox (Jazda Dowolna): wszystkie fury, silniki i tory od razu za darmo + Gierkowóz edytowalny aż do 10 000 KM!',
        'Każde auto ma osobny Build WYŚCIG i Build DRIFT — gra sama wybiera właściwy preset przed startem.',
      ],
    },
    {
      title: 'Skrzynia Biegów, Sprzęgło i Kamery',
      mood: 'Lekcja mechaniki jazdy',
      quip: '„Bieg sam się nie wrzuci, a z dobrego strzału ze sprzęgła idzie najładniejszy bok!”',
      speech: `Posłuchaj uważnie, ${driver}: prawdziwy kierowca panuje nad obrotami. Przyciskiem [${transKey}] przełączasz skrzynię między Automatem a Manualem ze sprzęgłem, a [${camKey}] zmieniasz jedną z 4 kamer — w tym kokpit z pierwszoosobową kierownicą!`,
      bullets: [
        `Manual ze sprzęgłem: [${shiftUpKey}] wyższy bieg, [${shiftDownKey}] niższy bieg, [${clutchKey}] sprzęgło (kopnięcie ze sprzęgła zerwie trakcję!).`,
        'Zegary na żywo pokazują obroty (RPM), LED-y zmiany biegu, ciśnienie turbo, bieg (R, N, 1–6) i prędkość KM/H.',
        'Wyższe biegi dają realistyczną prędkość maksymalną, a na podjazdach i zjazdach czuć realny ciężar auta.',
      ],
    },
    {
      title: 'Realistyczny Drift i Przekładka',
      mood: 'Praktyka na arenie poślizgów',
      quip: '„Nie prostuj kół! Płynna przekładka i ogień z wydechu robią robotę!”',
      speech: `Na 3 arenach driftowych kręcisz punkty solo i zamieniasz je w warsztatową gotówkę. Utrzymuj ciągły kąt albo przełóż auto z lewego w prawy bok poniżej 0.55 sekundy — wtedy wpada premia za Przekładkę!`,
      bullets: [
        `Inicjacja poślizgu: kopnięcie ze sprzęgła [${clutchKey} + ${throttleKey} + ${steerKey}] albo hamulec ręczny [${handbrakeKey}].`,
        'Przekładka: płynna zmiana kierunku poślizgu nabija coraz wyższy mnożnik combo bez utraty punktów.',
        'Chwilowe mnożniki: jazda blisko betonowych przeszkód (+1.3x BLISKO) lub tuż przy samej krawędzi (+1.8x KRAWĘDŹ).',
      ],
    },
    {
      title: 'Wielka Płyta i Boss Edward Gierek 1v1',
      mood: 'Ostrzeżenie instruktora Wocha',
      quip: '„Pamiętaj: na blokach nie ma barierek, a Gierek w swoim Gierkowozie nie bierze jeńców!”',
      speech: `Na koniec dwie ważne sprawy, ${driver}. Po pierwsze: tory Żelbet Master i Żelbet Track leżą na dachach wysokich bloków — spadek oznacza eliminację. Po drugie: w Menu czeka Boss Edward Gierek na pojedynek 1 na 1! Pokonaj go po wielką premię PLN i XP!`,
      bullets: [
        'Pojedynek 1 vs 1 z Bossem Edwardem Gierkiem: zmierz się z jego podkręconym Gierkowozem o ogromną nagrodę.',
        'Swapy Silników: im lepszy blok kupisz (od 1.9 TDI przez 2JZ aż po 8.0 W16 Quad), tym wyższy poziom części odblokujesz.',
        'Gotowy? Wciśnij start albo pomiń samouczek kiedy tylko zechcesz. Szerokości i przyczepności!',
      ],
    },
  ];
}

export const TutorialModal: React.FC<TutorialModalProps> = ({ nickname, gamepadStatus, onClose }) => {
  const steps = buildSteps(nickname, gamepadStatus);
  const [stepIdx, setStepIdx] = useState(0);
  const [typedLen, setTypedLen] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(false);

  const step = steps[stepIdx];
  const isLast = stepIdx === steps.length - 1;
  const isTyping = typedLen < step.speech.length;
  const visibleSpeech = step.speech.slice(0, typedLen);

  // Typewriter reveal whenever step changes
  useEffect(() => {
    setTypedLen(0);
    const interval = window.setInterval(() => {
      setTypedLen((prev) => {
        if (prev >= step.speech.length) {
          window.clearInterval(interval);
          return prev;
        }
        return prev + 2;
      });
    }, 18);
    return () => window.clearInterval(interval);
  }, [stepIdx, step.speech]);

  // Optional Polish Web Speech API narration when enabled by user
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      if (voiceEnabled) {
        const utter = new SpeechSynthesisUtterance(step.speech);
        utter.lang = 'pl-PL';
        utter.rate = 1.06;
        utter.pitch = 0.96;
        window.speechSynthesis.speak(utter);
      }
    } catch {
      // Ignore speech synthesis errors on headless browsers
    }
    return () => {
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
    };
  }, [stepIdx, step.speech, voiceEnabled]);

  const handleClose = () => {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tutorial-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
    >
      <div className="w-full max-w-2xl zelbet-panel border-2 border-[#f59e0b]/80 rounded-2xl overflow-hidden">
        <div className="zelbet-hazard-bar h-2 w-full" />
        <div className="p-5 sm:p-6">
          {/* Top Bar: Character Identity + Voice Toggle + Skip Button */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-4">
              <div className="relative shrink-0">
                <img
                  src="/assets/aistudio/image_36ae499e.png"
                  alt="Marek Woch — instruktor Eternite Racing"
                  className={`w-20 h-20 sm:w-24 sm:h-24 rounded-xl object-cover border-2 transition-transform duration-150 bg-[#232833] ${
                    isTyping ? 'border-[#fbbf24] scale-[1.03]' : 'border-[#f59e0b]'
                  }`}
                />
                <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap bg-[#f59e0b] text-[#111316] font-display font-bold text-[10px] uppercase px-2 py-0.5 rounded shadow">
                  MAREK WOCH
                </span>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-widest text-[#f59e0b]">
                  {step.mood}
                </div>
                <h2 id="tutorial-title" className="font-display text-2xl font-bold text-white mt-0.5">
                  {step.title}
                </h2>
                <div className="text-xs text-[#94a3b8] mt-0.5">
                  Kursant: <span className="text-[#e2e8f0] font-semibold">{nickname || 'Kierowca'}</span> · Krok {stepIdx + 1} / {steps.length}
                </div>
                <div className="mt-1.5 text-xs italic font-semibold text-[#fbbf24]">{step.quip}</div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVoiceEnabled((v) => !v)}
                title={voiceEnabled ? 'Wycisz lektora Wocha' : 'Odsłuchaj głos Wocha'}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  voiceEnabled
                    ? 'bg-[#282112] border-[#f59e0b] text-[#fbbf24]'
                    : 'bg-[#222732] border-[#323846] text-[#cbd5e1] hover:text-white'
                }`}
              >
                {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                {voiceEnabled ? 'Głos Wł.' : 'Czytaj'}
              </button>
              <button
                type="button"
                data-testid="skip-tutorial"
                onClick={handleClose}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#222732] hover:bg-[#323949] border border-[#3b4252] text-xs font-bold uppercase text-[#e2e8f0] cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5 text-[#f59e0b]" />
                Pomiń (Skip)
              </button>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Zamknij poradnik"
                className="p-1.5 rounded-lg bg-[#222732] hover:bg-[#2d3342] text-[#cbd5e1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Interactive Speech Bubble (click to skip typewriter animation) */}
          <div
            onClick={() => setTypedLen(step.speech.length)}
            className="mt-5 bg-[#141923] border border-[#f59e0b]/40 p-4 rounded-xl text-sm text-[#f1f5f9] leading-relaxed cursor-pointer relative"
            title={isTyping ? 'Kliknij, aby pokazać całą wypowiedź' : undefined}
          >
            <div className="flex items-center justify-between mb-1.5">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#f59e0b]">
                <MessageSquareQuote className="w-3.5 h-3.5" />
                Wypowiedź Instruktora
              </span>
              {isTyping && (
                <span className="text-[10px] text-[#94a3b8]">Mówi... (kliknij by przyspieszyć)</span>
              )}
            </div>
            <p>
              „{visibleSpeech}
              {isTyping ? '▌' : '”'}
            </p>
          </div>

          <ul className="mt-4 space-y-2">
            {step.bullets.map((b, i) => (
              <li key={i} className="flex items-start gap-2.5 text-sm text-[#cbd5e1]">
                <span className="mt-1.5 w-2 h-2 rounded-xs bg-[#f59e0b] shrink-0" />
                <span>{b}</span>
              </li>
            ))}
          </ul>

          {/* Navigation Footer */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#2a303d]">
            <button
              type="button"
              onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
              disabled={stepIdx === 0}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#222732] hover:bg-[#2d3342] disabled:opacity-40 text-sm font-semibold text-white cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-4 h-4" />
              Wstecz
            </button>

            <div className="flex gap-1.5">
              {steps.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Krok ${i + 1}`}
                  onClick={() => setStepIdx(i)}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    i === stepIdx ? 'w-6 bg-[#f59e0b]' : 'w-2 bg-[#374151]'
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center gap-2">
              {!isLast && (
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-3 py-2 rounded-lg bg-[#1e232d] hover:bg-[#2a303e] text-xs font-semibold text-[#94a3b8] hover:text-white cursor-pointer"
                >
                  Pomiń
                </button>
              )}
              {isLast ? (
                <button
                  type="button"
                  onClick={handleClose}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#111316] font-display font-bold text-sm uppercase tracking-wider cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Zaczynam Jazdę!
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStepIdx((s) => Math.min(steps.length - 1, s + 1))}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#111316] font-display font-bold text-sm uppercase tracking-wider cursor-pointer"
                >
                  Dalej
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

