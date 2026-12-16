import { useEffect, useRef, useState, useCallback } from 'react';
import { mediaDevices, RTCPeerConnection } from 'react-native-webrtc';
import { appRole } from '../lib/accountPolicy';
import { videoSocket } from '../lib/videoSocket';
import { attachCall } from '../lib/callSignaling';
import { joinCall, leaveCall } from '../services/videoCallService';

export function useVideoCall({ callId, otherUserId }) {
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [callStatus, setCallStatus] = useState('idle');
  const [error, setError] = useState(null);
  const [isMuted, setMuted] = useState(false);
  const [isCameraOff, setCameraOff] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const current = useRef(null);

  const leave = useCallback(() => {
    const call = current.current;
    call?.notifyEnd();
    call?.stop();
    setCallStatus('ended');
    // Do not keep the camera running while waiting for HTTP.
    leaveCall(callId).catch(() => {});
  }, [callId]);

  useEffect(() => {
    let active = true;
    let timer, pc, stream, socket, detach;
    function stop() {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      detach?.();
      stream?.getTracks().forEach(track => track.stop());
      pc?.close();
      setLocalStream(null);
      setRemoteStream(null);
      current.current = null;
    }

    function fail(reason) {
      if (!active) return;
      stop();
      setError(reason);
      setCallStatus('failed');
    }

    current.current = {
      stop,
      notifyEnd() {
        if (socket?.connected) socket.emit('end_call', { callId });
      },
    };
    setCallStatus('connecting');
    setError(null);
    setMuted(false);
    setCameraOff(false);

    async function start() {
      const result = await joinCall(callId);
      if (!active) return;
      if (!result.success) return fail('JOIN_FAILED');

      stream = await mediaDevices.getUserMedia({ audio: true, video: { facingMode: 'user' } });
      if (!active) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      setLocalStream(stream);
      pc = new RTCPeerConnection({ iceServers: result.data?.iceServers || [] });
      stream.getTracks().forEach(track => pc.addTrack(track, stream));
      pc.ontrack = event => {
        if (active && event.streams?.[0]) setRemoteStream(event.streams[0]);
      };
      pc.onconnectionstatechange = () => {
        if (!active) return;
        if (pc.connectionState === 'connected') {
          clearTimeout(timer);
          setCallStatus('active');
        } else if (pc.connectionState === 'failed') fail('PEER_CONNECTION_FAILED');
      };

      socket = await videoSocket.connect();
      if (!active) return;
      detach = attachCall({
        socket, pc, callId, otherUserId, offerer: appRole === 'patient',
        onError: fail,
        onEnd: () => { stop(); setCallStatus('ended'); },
      });
    }

    timer = setTimeout(() => fail('OTHER_PARTY_NOT_ANSWERING'), 60000);
    start().catch(() => fail('JOIN_FAILED'));
    return stop;
  }, [callId, otherUserId, attempt]);

  function toggleMute() {
    if (!localStream) return;
    localStream.getAudioTracks().forEach(track => { track.enabled = isMuted; });
    setMuted(!isMuted);
  }

  function toggleCamera() {
    if (!localStream) return;
    localStream.getVideoTracks().forEach(track => { track.enabled = isCameraOff; });
    setCameraOff(!isCameraOff);
  }

  function switchCamera() {
    localStream?.getVideoTracks()[0]?._switchCamera?.();
  }

  return {
    localStream, remoteStream, callStatus, isMuted, isCameraOff, error,
    join: () => setAttempt(n => n + 1), leave, toggleMute, toggleCamera, switchCamera,
  };
}
