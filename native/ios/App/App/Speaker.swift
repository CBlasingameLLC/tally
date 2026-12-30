import AVFoundation

/// Plays the app's short recordings (public/sounds, shared with the website).
/// They follow the silent switch, and never interrupt what's already playing.
final class Speaker: @unchecked Sendable {
    /// Players are only touched here. Starting one can take a moment, which the
    /// main thread doesn't have in the middle of an animation.
    private let queue = DispatchQueue(label: "speaker", qos: .userInteractive)
    private var players: [String: AVAudioPlayer] = [:]

    init() {
        queue.async {
            try? AVAudioSession.sharedInstance().setCategory(.ambient)
            let files = Bundle.main.urls(forResourcesWithExtension: "wav", subdirectory: "public/sounds") ?? []
            for file in files {
                let player = try? AVAudioPlayer(contentsOf: file)
                player?.prepareToPlay()
                self.players[file.deletingPathExtension().lastPathComponent] = player
            }
        }
    }

    func play(_ name: String) {
        queue.async {
            guard let player = self.players[name] else { return }
            player.currentTime = 0
            player.play()
        }
    }
}
