// claude 수정 (2026-12-10): 포피바라 캐릭터 SVG 신설 — 설계 시안의 카피바라(헤드셋·PJR 명찰)를 옮기고 표정은 CSS(data-mood)로 바꾼다
import React from 'react';
import { PopybaraMood } from './constants';

interface Props {
  mood: PopybaraMood;
  pointing: boolean;
  talking: boolean;
  waving: boolean;
}

/** 표정(mood)·가리키기·말하기·손 흔들기 상태만 받아 그리는 순수 표시 컴포넌트. */
const PopybaraCharacter: React.FC<Props> = ({ mood, pointing, talking, waving }) => (
  <svg
    className={`popy-svg${talking ? ' talk' : ''}${waving ? ' wave' : ''}`}
    data-mood={mood}
    data-point={pointing ? 'on' : 'off'}
    viewBox="0 0 140 140"
    aria-hidden="true"
  >
    <ellipse cx="70" cy="133" rx="34" ry="5" fill="#0f172a" opacity=".14" />
    <g className="popy-fx">
      <path className="popy-tw" d="M26 24Q26 30 32 30Q26 30 26 36Q26 30 20 30Q26 30 26 24z" fill="#fbbf24" />
      <path className="popy-tw" d="M118 41.5Q118 46 122.5 46Q118 46 118 50.5Q118 46 113.5 46Q118 46 118 41.5z" fill="#fbbf24" />
      <path className="popy-tw" d="M20 54.5Q20 58 23.5 58Q20 58 20 61.5Q20 58 16.5 58Q20 58 20 54.5z" fill="#93c5fd" />
    </g>
    <g className="popy-bob">
      <ellipse cx="54" cy="126" rx="9" ry="6" fill="#a26c3a" />
      <ellipse cx="86" cy="126" rx="9" ry="6" fill="#a26c3a" />
      <ellipse cx="70" cy="110" rx="36" ry="21" fill="#d29e66" />
      <ellipse cx="42" cy="35" rx="9" ry="8" fill="#a26c3a" />
      <ellipse cx="98" cy="35" rx="9" ry="8" fill="#a26c3a" />
      <ellipse cx="42" cy="36" rx="4.5" ry="4" fill="#f6b8a8" />
      <ellipse cx="98" cy="36" rx="4.5" ry="4" fill="#f6b8a8" />
      <rect x="28" y="30" width="84" height="74" rx="36" fill="#dcaa72" />
      <path d="M62 33q4-7 8-1q4-7 8 1" stroke="#a26c3a" strokeWidth="2.6" fill="none" strokeLinecap="round" />
      <rect x="48" y="62" width="44" height="34" rx="17" fill="#f3d3a6" />
      <path d="M70 77.5c-2.4-3.2-8.4-5.2-8.4-9.6 0-2.7 2.2-4.5 4.7-4.5 1.6 0 2.9.8 3.7 2.1.8-1.3 2.1-2.1 3.7-2.1 2.5 0 4.7 1.8 4.7 4.5 0 4.4-6 6.4-8.4 9.6z" fill="#6b3a1c" />
      <g className="popy-m-w">
        <path d="M70 77.5v3" stroke="#6b3a1c" strokeWidth="2" strokeLinecap="round" />
        <path d="M62 80.5q4 4.8 8 0q4 4.8 8 0" stroke="#6b3a1c" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <g className="popy-m-open">
        <path d="M61.5 81.5q8.5 12 17 0z" fill="#6b3a1c" />
        <ellipse cx="70" cy="87.4" rx="4.6" ry="2.6" fill="#fb7185" />
      </g>
      <g className="popy-m-o">
        <ellipse cx="70" cy="86" rx="3.4" ry="4" fill="#6b3a1c" />
      </g>
      <g className="popy-m-flat">
        <path d="M65 85q5 1.6 10 0" stroke="#6b3a1c" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      </g>
      <ellipse cx="38" cy="74" rx="7" ry="4.6" fill="#f8a5b5" opacity=".8" />
      <ellipse cx="102" cy="74" rx="7" ry="4.6" fill="#f8a5b5" opacity=".8" />
      <g className="popy-e-dot">
        <g className="popy-blink">
          <g className="popy-pupil">
            <ellipse cx="50" cy="57" rx="5.8" ry="7" fill="#3b2412" />
            <ellipse cx="90" cy="57" rx="5.8" ry="7" fill="#3b2412" />
            <circle cx="52.2" cy="54" r="2.2" fill="#fff" />
            <circle cx="92.2" cy="54" r="2.2" fill="#fff" />
          </g>
        </g>
      </g>
      <g className="popy-e-happy">
        <path d="M43 58q7-8 14 0M83 58q7-8 14 0" stroke="#3b2412" strokeWidth="3.4" fill="none" strokeLinecap="round" />
      </g>
      <g className="popy-e-wide">
        <path d="M41 44l10 3M99 44l-10 3" stroke="#3b2412" strokeWidth="2.8" strokeLinecap="round" />
        <ellipse cx="50" cy="57" rx="7" ry="8" fill="#3b2412" />
        <ellipse cx="90" cy="57" rx="7" ry="8" fill="#3b2412" />
        <circle cx="52.5" cy="54" r="2.6" fill="#fff" />
        <circle cx="92.5" cy="54" r="2.6" fill="#fff" />
      </g>
      <g className="popy-e-think">
        <ellipse cx="52" cy="54" rx="5.5" ry="6.5" fill="#3b2412" />
        <ellipse cx="92" cy="54" rx="5.5" ry="6.5" fill="#3b2412" />
        <circle cx="54" cy="51.5" r="2" fill="#fff" />
        <circle cx="94" cy="51.5" r="2" fill="#fff" />
        <g fill="#93c5fd">
          <circle cx="118" cy="28" r="4" />
          <circle cx="126" cy="18" r="2.8" />
          <circle cx="132" cy="10" r="1.8" />
        </g>
      </g>
      <path d="M30 56Q28 12 70 12T110 56" stroke="#60a5fa" strokeWidth="6" fill="none" strokeLinecap="round" />
      <rect x="20" y="48" width="14" height="22" rx="7" fill="#3b82f6" />
      <rect x="106" y="48" width="14" height="22" rx="7" fill="#3b82f6" />
      <path d="M26 70q1 18 22 20" stroke="#3b82f6" strokeWidth="3.2" fill="none" strokeLinecap="round" />
      <path d="M51 90c-1.6-3.4-6.4-2.4-5.6 1 .6 2.6 5.6 5.6 5.6 5.6s5-3 5.6-5.6c.8-3.4-4-4.4-5.6-1z" fill="#f472b6" />
      <rect x="55" y="103" width="30" height="14" rx="7" fill="#fff" stroke="#2563eb" strokeWidth="1.8" />
      <text x="70" y="113.2" textAnchor="middle" fontSize="9" fontWeight="700" fill="#2563eb" fontFamily="Inter,sans-serif">PJR</text>
      <ellipse className="popy-arm-rest-l" cx="46" cy="116" rx="7" ry="6" fill="#dcaa72" />
      <ellipse className="popy-arm-rest-r" cx="94" cy="116" rx="7" ry="6" fill="#dcaa72" />
      <g className="popy-arm-point">
        <path d="M48 110q-16-4-28-12" stroke="#dcaa72" strokeWidth="10" strokeLinecap="round" fill="none" />
        <circle cx="18" cy="97" r="6" fill="#dcaa72" />
      </g>
      <g className="popy-arm-wave">
        <path d="M94 108q12-6 16-20" stroke="#dcaa72" strokeWidth="10" strokeLinecap="round" fill="none" />
        <circle cx="111" cy="86" r="6" fill="#dcaa72" />
      </g>
    </g>
  </svg>
);

export default PopybaraCharacter;
