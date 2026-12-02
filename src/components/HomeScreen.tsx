import React, { useState } from 'react';
import { Compass, Siren, Briefcase, ArrowRight, ShieldCheck, Sparkles, AlertTriangle, Navigation, Zap, MapPin } from 'lucide-react';
import { TravelModeId } from '../types.ts';
import { TRAVEL_MODES, MOCK_INCIDENTS } from '../data/mockData.ts';
import heroTravelImg from '../assets/images/navora_hero_travel_1796205808397.jpg';
import touristModeImg from '../assets/images/mode_tourist_landmark_1796205808661.jpg';
import emergencyModeImg from '../assets/images/mode_emergency_ambulance_1796206406498.jpg';
import commuterModeImg from '../assets/images/mode_commuter_boulevard_1796205809636.jpg';

interface HomeScreenProps {
  onSelectMode: (mode: TravelModeId, presetDestination?: string) => void;
}

const MODE_CARD_VISUALS: Record<
  TravelModeId,
  { src: string; alt: string; fallbackGradient: string }
> = {
  tourist: {
    src: touristModeImg,
    alt: 'Golden hour coastal riverside promenade and historic dome landmark along a scenic sightseeing route',
    fallbackGradient: 'from-amber-950/90 via-slate-900 to-orange-950/70',
  },
  emergency: {
    src: emergencyModeImg,
    alt: 'Emergency ambulance speeding down an unobstructed green-lit city avenue at twilight',
    fallbackGradient: 'from-rose-950/90 via-slate-900 to-red-950/70',
  },
  commuter: {
    src: commuterModeImg,
    alt: 'Wide illuminated multi-lane urban boulevard with smooth evening commuter traffic flow',
    fallbackGradient: 'from-emerald-950/90 via-slate-900 to-teal-950/70',
  },
};

export const HomeScreen: React.FC<HomeScreenProps> = ({ onSelectMode }) => {
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const modesList = Object.values(TRAVEL_MODES);
  const activeClosures = MOCK_INCIDENTS.filter((i) => i.type === 'closure').length;
  const activeAccidents = MOCK_INCIDENTS.filter((i) => i.type === 'accident').length;

  const markImageFailed = (key: string) => {
    setFailedImages((prev) => ({ ...prev, [key]: true }));
  };

  const renderModeIcon = (iconName: string, className: string) => {
    switch (iconName) {
      case 'Compass':
        return <Compass className={className} />;
      case 'Siren':
        return <Siren className={className} />;
      case 'Briefcase':
        return <Briefcase className={className} />;
      default:
        return <Navigation className={className} />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navigation Bar */}
      <header className="border-b border-slate-800/80 bg-slate-900/60 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-sky-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-indigo-500/20 ring-1 ring-white/20">
              <Navigation className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl font-bold tracking-tight text-white">Navora</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-medium border border-indigo-500/30">
                  Smart Navigator
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">Navigate Your Way</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700/60 text-xs text-slate-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span className="font-medium text-emerald-400">Live Traffic Engine</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-7 md:py-10 flex flex-col justify-between">
        <div>
          {/* Real-time Highway Incident Alert Ticker */}
          <div className="mb-8 p-3.5 sm:p-4 rounded-xl bg-gradient-to-r from-amber-950/40 via-slate-900/60 to-rose-950/40 border border-amber-500/30 shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">Live Incident Monitoring</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">Real-time</span>
                </div>
                <p className="text-xs sm:text-sm text-slate-300">
                  {activeClosures} active road closures & {activeAccidents} collisions detected on regional corridors. All modes compute avoidance routes.
                </p>
              </div>
            </div>
            <button
              onClick={() => onSelectMode('commuter')}
              className="text-xs text-amber-300 hover:text-amber-200 underline font-medium whitespace-nowrap self-end sm:self-auto"
            >
              View incident map &rarr;
            </button>
          </div>

          {/* Editorial Split Hero with Scenic Travel Showcase */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center mb-10 md:mb-12">
            <div className="lg:col-span-6 text-center lg:text-left">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-800/80 border border-slate-700/80 text-xs text-slate-300 mb-4">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Tailored routing for who you are & how you travel</span>
              </div>
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight leading-[1.12]">
                Choose Your{' '}
                <span className="bg-gradient-to-r from-sky-400 via-indigo-400 to-amber-300 bg-clip-text text-transparent">
                  Travel Mode
                </span>
              </h1>
              <p className="mt-4 text-slate-400 text-sm sm:text-base max-w-2xl mx-auto lg:mx-0 leading-relaxed">
                Different journeys require different priorities. Choose from our 3 specialized modes for curated sightseeing tours, rapid emergency clearance, or the best low-congestion, cost-effective route on wide, well-lit roads.
              </p>
            </div>

            <div className="lg:col-span-6">
              <div className="relative aspect-video rounded-2xl overflow-hidden border border-slate-800/90 bg-gradient-to-br from-slate-900 via-indigo-950/60 to-slate-950 shadow-2xl shadow-sky-950/30">
                {!failedImages.hero ? (
                  <img
                    src={heroTravelImg}
                    alt="Coastal twilight highway winding beside a calm harbor and illuminated skyline"
                    referrerPolicy="no-referrer"
                    onError={() => markImageFailed('hero')}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-sky-950/70 via-slate-900 to-indigo-950/80">
                    <MapPin className="w-10 h-10 text-sky-400/60" />
                  </div>
                )}
                {/* Dark atmospheric gradient scrim for crisp UI integration */}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-transparent pointer-events-none" />
                <div className="absolute bottom-3.5 left-4 right-4 flex items-center justify-between gap-3 pointer-events-none">
                  <div className="flex items-center gap-2 text-xs text-slate-200 font-medium">
                    <Navigation className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>Live road-speed telemetry across coastal, scenic & urban corridors</span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 3 Distinct Travel-Mode Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
            {modesList.map((mode) => {
              const isTourist = mode.id === 'tourist';
              const isEmergency = mode.id === 'emergency';
              const visual = MODE_CARD_VISUALS[mode.id];
              const isBroken = failedImages[mode.id];

              return (
                <div
                  key={mode.id}
                  onClick={() => onSelectMode(mode.id)}
                  className={`group relative rounded-2xl overflow-hidden bg-slate-900/85 hover:bg-slate-900 border transition-all duration-300 flex flex-col justify-between cursor-pointer shadow-lg hover:shadow-2xl hover:-translate-y-1.5 ${
                    isTourist
                      ? 'border-amber-500/40 hover:border-amber-400 hover:shadow-amber-500/10'
                      : isEmergency
                      ? 'border-red-500/40 hover:border-red-400 hover:shadow-red-500/10'
                      : 'border-emerald-500/40 hover:border-emerald-400 hover:shadow-emerald-500/10'
                  }`}
                >
                  {/* Top 16:9 Travel Photography Banner */}
                  <div>
                    <div
                      className={`relative aspect-video w-full overflow-hidden bg-gradient-to-br ${visual.fallbackGradient}`}
                    >
                      {!isBroken ? (
                        <img
                          src={visual.src}
                          alt={visual.alt}
                          referrerPolicy="no-referrer"
                          onError={() => markImageFailed(mode.id)}
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center opacity-40">
                          {renderModeIcon(mode.iconName, 'w-12 h-12 text-white')}
                        </div>
                      )}

                      {/* Contrast scrim blending image seamlessly into card */}
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/40 to-slate-950/20 pointer-events-none" />

                      {/* Overlaid Mode Icon & Badge */}
                      <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-2">
                        <div
                          className={`w-11 h-11 rounded-xl flex items-center justify-center shadow-lg ring-1 ring-white/20 transition-transform duration-300 group-hover:scale-110 ${
                            isTourist
                              ? 'bg-gradient-to-tr from-amber-600 to-orange-500 text-white shadow-amber-500/30'
                              : isEmergency
                              ? 'bg-gradient-to-tr from-red-600 to-rose-500 text-white shadow-red-500/30 animate-pulse'
                              : 'bg-gradient-to-tr from-emerald-600 to-teal-500 text-white shadow-emerald-500/30'
                          }`}
                        >
                          {renderModeIcon(mode.iconName, 'w-5 h-5')}
                        </div>

                        <span
                          className={`text-[11px] font-semibold uppercase px-2.5 py-1 rounded-full border backdrop-blur-md ${
                            isTourist
                              ? 'bg-amber-950/75 text-amber-200 border-amber-400/40'
                              : isEmergency
                              ? 'bg-red-950/75 text-red-200 border-red-400/40'
                              : 'bg-emerald-950/75 text-emerald-200 border-emerald-400/40'
                          }`}
                        >
                          {mode.badge}
                        </span>
                      </div>
                    </div>

                    {/* Mode Card Body */}
                    <div className="p-6 pb-4">
                      <h3 className="text-xl font-bold text-white group-hover:text-white mb-1.5 transition-colors">
                        {mode.title}
                      </h3>
                      <p className="text-xs font-medium text-slate-300 mb-2.5">{mode.subtitle}</p>
                      <p className="text-xs text-slate-400 leading-relaxed mb-4">{mode.corePriority}</p>

                      {/* Concise Feature Highlights (2 smaller points) */}
                      <div className="space-y-1.5 pt-2.5 border-t border-slate-800/90">
                        {mode.keyFeatures.slice(0, 2).map((feat, idx) => (
                          <div key={idx} className="flex items-start gap-1.5 text-[10px] leading-snug text-slate-400">
                            <span
                              className={`w-1 h-1 rounded-full mt-1.5 shrink-0 ${
                                isTourist
                                  ? 'bg-amber-400'
                                  : isEmergency
                                  ? 'bg-red-400'
                                  : 'bg-emerald-400'
                              }`}
                            />
                            <span>{feat}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Call to action button */}
                  <div className="px-6 pb-6 pt-1">
                    <div
                      className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                        isTourist
                          ? 'bg-amber-500/20 text-amber-200 group-hover:bg-amber-500 group-hover:text-slate-950'
                          : isEmergency
                          ? 'bg-red-500/20 text-red-200 group-hover:bg-red-600 group-hover:text-white'
                          : 'bg-emerald-500/20 text-emerald-200 group-hover:bg-emerald-500 group-hover:text-slate-950'
                      }`}
                    >
                      <span>Plan in {mode.title}</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer info */}
        <footer className="mt-10 pt-6 border-t border-slate-900 text-center text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p>Navora — Navigate Your Way • Real-time traffic, closures & specialized routing</p>
          <div className="flex items-center gap-4 text-xs">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" /> Safety Index
            </span>
            <span className="flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-emerald-400" /> Cost-Effective Eco
            </span>
          </div>
        </footer>
      </main>
    </div>
  );
};
