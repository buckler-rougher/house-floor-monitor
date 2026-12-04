import PDFKit
import Foundation
let a = CommandLine.arguments
guard a.count == 3, let doc = PDFDocument(url: URL(fileURLWithPath: a[1])) else { print("usage: pdf-text in.pdf out.txt"); exit(1) }
var out = ""
for i in 0..<doc.pageCount { out += "=====PAGE \(i + 1)=====\n" + (doc.page(at: i)?.string ?? "") + "\n" }
try out.write(toFile: a[2], atomically: true, encoding: .utf8)
print("pages:", doc.pageCount)
