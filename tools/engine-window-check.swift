// Disposable macOS test runners only. The acceptance driver passes a PNG over
// stdin and captures stdout privately. Never log the desktop image or its text.
import Foundation
import Vision

let image = FileHandle.standardInput.readDataToEndOfFile()
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
request.recognitionLanguages = ["en-US"]
let handler = VNImageRequestHandler(data: image, options: [:])
try handler.perform([request])

for observation in request.results ?? [] {
    guard let candidate = observation.topCandidates(1).first else { continue }
    let digits = candidate.string.filter { !$0.isWhitespace }
    if digits.count == 8 && digits.allSatisfy({ $0.isASCII && $0.isNumber }) {
        print(digits)
    }
}
