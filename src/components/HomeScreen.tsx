import React from 'react';
import { Compass, GraduationCap, Siren, Briefcase, ArrowRight, ShieldCheck, Sparkles, AlertTriangle, Navigation, MapPin, Zap } from 'lucide-react';
import { TravelModeId } from '../types.ts';
import { TRAVEL_MODES, MOCK_INCIDENTS } from '../data/mockData.ts';
import { GLOBAL_PRESET_LOCATIONS } from '../services/geocodingService.ts';

interface HomeScreenProps {
  onSelectMode: (mode: TravelModeId, presetDestination?: string) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({ onSelectMode }) => {
  const modesList = Object.values(TRAVEL_MODES);
  const activeClosures = MOCK_INCIDENTS.filter((i) => i.type === 'closure').length;
  const activeAccidents = MOCK_INCIDENTS.filter((i) => i.type === 'accident').length;

  const renderModeIcon = (iconName: string, className: string) => {
    switch (iconName) {
      case 'Compass':
        return <Compass className={className} />;
      case 'GraduationCap':
        return <GraduationCap className={className} />;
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
                <span className="text-xl font-bold tracking-tight text-white">OmniRoute</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-medium border border-indigo-500/30">
                  Smart Navigator
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">Intelligent multi-criteria journey routing</p>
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
      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 md:py-12 flex flex-col justify-between">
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

          {/* Hero Title */}
          <div className="text-center max-w-3xl mx-auto mb-10 md:mb-14">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-800/80 border border-slate-700/80 text-xs text-slate-300 mb-4">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Tailored routing for who you are & how you travel</span>
            </div>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight leading-tight">
              Choose Your <span className="bg-gradient-to-r from-sky-400 via-indigo-400 to-amber-300 bg-clip-text text-transparent">Travel Mode</span>
            </h1>
            <p className="mt-3 text-slate-400 text-sm sm:text-base max-w-2xl mx-auto">
              Different journeys require different priorities. Select a specialized travel profile to calculate routes customized for scenery, safety, maximum speed, or lowest commute costs.
            </p>
          </div>

          {/* 4 Distinct Travel-Mode Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
            {modesList.map((mode) => {
              const isTourist = mode.id === 'tourist';
              const isStudent = mode.id === 'student';
              const isEmergency = mode.id === 'emergency';
              const isCommuter = mode.id === 'commuter';

              return (
                <div
                  key={mode.id}
                  onClick={() => onSelectMode(mode.id)}
                  className={`group relative rounded-2xl p-6 bg-slate-900/80 hover:bg-slate-900 border transition-all duration-300 flex flex-col justify-between cursor-pointer shadow-lg hover:shadow-2xl hover:-translate-y-1.5 ${
                    isTourist
                      ? 'border-amber-500/40 hover:border-amber-400 hover:shadow-amber-500/10'
                      : isStudent
                      ? 'border-indigo-500/40 hover:border-indigo-400 hover:shadow-indigo-500/10'
                      : isEmergency
                      ? 'border-red-500/40 hover:border-red-400 hover:shadow-red-500/10'
                      : 'border-emerald-500/40 hover:border-emerald-400 hover:shadow-emerald-500/10'
                  }`}
                >
                  {/* Decorative background glow */}
                  <div
                    className={`absolute -top-12 -right-12 w-32 h-32 rounded-full blur-3xl opacity-20 pointer-events-none group-hover:opacity-40 transition-opacity ${
                      isTourist
                        ? 'bg-amber-500'
                        : isStudent
                        ? 'bg-indigo-500'
                        : isEmergency
                        ? 'bg-red-500'
                        : 'bg-emerald-500'
                    }`}
                  />

                  <div>
                    {/* Header: Icon & Badge */}
                    <div className="flex items-center justify-between mb-4">
                      <div
                        className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-md transition-transform duration-300 group-hover:scale-110 ${
                          isTourist
                            ? 'bg-gradient-to-tr from-amber-600 to-orange-500 text-white shadow-amber-500/20'
                            : isStudent
                            ? 'bg-gradient-to-tr from-indigo-600 to-blue-500 text-white shadow-indigo-500/20'
                            : isEmergency
                            ? 'bg-gradient-to-tr from-red-600 to-rose-500 text-white shadow-red-500/20 animate-pulse'
                            : 'bg-gradient-to-tr from-emerald-600 to-teal-500 text-white shadow-emerald-500/20'
                        }`}
                      >
                        {renderModeIcon(mode.iconName, 'w-7 h-7')}
                      </div>

                      <span
                        className={`text-[11px] font-semibold uppercase px-2.5 py-1 rounded-full border ${
                          isTourist
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            : isStudent
                            ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                            : isEmergency
                            ? 'bg-red-500/15 text-red-300 border-red-500/30'
                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        }`}
                      >
                        {mode.badge}
                      </span>
                    </div>

                    {/* Mode Title & Subtitle */}
                    <h3 className="text-xl font-bold text-white group-hover:text-white mb-2 transition-colors">
                      {mode.title}
                    </h3>
                    <p className="text-xs font-medium text-slate-300 mb-3">{mode.subtitle}</p>
                    <p className="text-xs text-slate-400 leading-relaxed mb-5">{mode.corePriority}</p>

                    {/* Feature highlights list */}
                    <div className="space-y-2 mb-6 pt-3 border-t border-slate-800">
                      {mode.keyFeatures.slice(0, 3).map((feat, idx) => (
                        <div key={idx} className="flex items-start gap-2 text-[11px] text-slate-300">
                          <span
                            className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${
                              isTourist
                                ? 'bg-amber-400'
                                : isStudent
                                ? 'bg-indigo-400'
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

                  {/* Call to action button */}
                  <div
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                      isTourist
                        ? 'bg-amber-500/20 text-amber-200 group-hover:bg-amber-500 group-hover:text-slate-950'
                        : isStudent
                        ? 'bg-indigo-500/20 text-indigo-200 group-hover:bg-indigo-500 group-hover:text-white'
                        : isEmergency
                        ? 'bg-red-500/20 text-red-200 group-hover:bg-red-600 group-hover:text-white'
                        : 'bg-emerald-500/20 text-emerald-200 group-hover:bg-emerald-500 group-hover:text-slate-950'
                    }`}
                  >
                    <span>Plan in {mode.title}</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quick Start Popular Destinations */}
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-sky-400" />
                  Popular Destination Presets
                </h4>
                <p className="text-xs text-slate-400">Quickly test mode-specific routing to prominent metro hubs</p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                GLOBAL_PRESET_LOCATIONS[5], // Times Square
                GLOBAL_PRESET_LOCATIONS[2], // Golden Gate
                GLOBAL_PRESET_LOCATIONS[10], // Big Ben London
                GLOBAL_PRESET_LOCATIONS[13], // Eiffel Tower Paris
              ].map((dest) => (
                <button
                  key={dest.id}
                  onClick={() => onSelectMode('tourist', dest.address)}
                  className="text-left p-3 rounded-xl bg-slate-800/70 hover:bg-slate-800 border border-slate-700/60 hover:border-slate-600 transition-all group"
                >
                  <p className="text-xs font-medium text-slate-200 group-hover:text-white truncate">{dest.name}</p>
                  <p className="text-[10px] text-slate-400 truncate mt-0.5">{dest.address}</p>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer info */}
        <footer className="mt-12 pt-6 border-t border-slate-900 text-center text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p>OmniRoute Journey Intelligence Engine • Real-time traffic, closures & specialized routing</p>
          <div className="flex items-center gap-4 text-xs">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" /> Safety Index
            </span>
            <span className="flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-emerald-400" /> Zero Tolls
            </span>
          </div>
        </footer>
      </main>
    </div>
  );
};
