import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { apiClient } from '../lib/apiClient';

const EMPTY_PATIENT = {
  name: '',
  email: '',
  painLocation: null,
};

const PatientContext = createContext(null);

// The initial account already came from a successful /auth/me/init. Profile
// refreshes update display fields only and cannot change the navigation gate.
export function PatientProvider({ user, children }) {
  const [patient, setPatient] = useState({
    ...EMPTY_PATIENT, name: user?.name || '', email: user?.email || '',
  });
  const [isOnboardingComplete, setComplete] = useState(user?.onboardingCompleted === true);
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    if (!user) return;
    const request = ++sequence.current;
    const { success, data } = await apiClient.get('/patient/profile');
    if (!success || request !== sequence.current || data?._id !== user._id || data?.role !== 'patient') return;
    setPatient(previous => ({
      ...previous, name: data.name || '', email: data.email || '', painLocation: data.painLocation || null,
    }));
  }, [user]);

  useEffect(() => {
    refresh();
    return () => { sequence.current++; };
  }, [refresh]);

  return (
    <PatientContext.Provider value={{
      ...patient,
      isOnboardingComplete,
      completeOnboarding: () => { setComplete(true); refresh(); },
      refresh,
    }}>
      {children}
    </PatientContext.Provider>
  );
}

export function usePatient() {
  var context = useContext(PatientContext);
  if (!context) {
    throw new Error('usePatient must be used inside PatientProvider');
  }
  return context;
}
