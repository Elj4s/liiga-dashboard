import { useState } from 'react'
import './index.css'
import { useGameData } from './hooks/useGameData'
import GameInput from './components/GameInput'
import GameDashboard from './components/GameDashboard'
import Login from './components/Login'

export default function App() {
  const [authenticated, setAuthenticated] = useState(
    () => sessionStorage.getItem('authenticated') === 'true'
  )
  const { data, loading, error, fetchGame, isLive, lastUpdated, gameStatus } = useGameData()

  if (!authenticated) {
    return <Login onLogin={() => setAuthenticated(true)} />
  }

  return (
    <div className="min-h-screen bg-slate-100 text-gray-900">
      <div className="max-w-7xl mx-auto px-4 py-6">
        <GameInput onFetch={fetchGame} loading={loading} />

        {loading && (
          <div className="flex items-center justify-center py-20">
            <div className="text-gray-400 text-lg animate-pulse">Ladataan ottelutietoja…</div>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700">
            <span className="font-semibold">Virhe:</span> {error}
          </div>
        )}

        {data && !loading && <GameDashboard data={data} isLive={isLive} lastUpdated={lastUpdated} gameStatus={gameStatus} />}

        {!data && !loading && !error && (
          <div className="text-center py-20 text-gray-400">
            <div className="text-5xl mb-4">🏒</div>
            <div className="text-lg">Valitse ottelu aloittaaksesi analyysin</div>
          </div>
        )}
      </div>
    </div>
  )
}
