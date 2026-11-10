/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { TravelModeId } from './types.ts';
import { HomeScreen } from './components/HomeScreen.tsx';
import { JourneyPlanningScreen } from './components/JourneyPlanningScreen.tsx';
import { QuotaBanner } from './components/QuotaBanner.tsx';

import { APIProvider } from '@vis.gl/react-google-maps';
import { GOOGLE_MAPS_API_KEY } from './config/maps.ts';

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<'home' | 'planner'>('home');
  const [selectedMode, setSelectedMode] = useState<TravelModeId>('tourist');
  const [presetDestination, setPresetDestination] = useState<string | undefined>(undefined);

  const handleSelectMode = (mode: TravelModeId, destination?: string) => {
    setSelectedMode(mode);
    setPresetDestination(destination);
    setCurrentScreen('planner');
  };

  return (
    <APIProvider apiKey={GOOGLE_MAPS_API_KEY} libraries={['places', 'geometry', 'routes']}>
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-indigo-500 selection:text-white">
        {/* Google Maps Quota Defense Banner (mandated by SKILL.md) */}
        <QuotaBanner />

        {/* Screen Router */}
        {currentScreen === 'home' ? (
          <HomeScreen onSelectMode={handleSelectMode} />
        ) : (
          <JourneyPlanningScreen
            initialMode={selectedMode}
            initialDestination={presetDestination}
            onBackToHome={() => setCurrentScreen('home')}
          />
        )}
      </div>
    </APIProvider>
  );
}
