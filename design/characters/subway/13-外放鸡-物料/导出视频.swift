import Foundation
import AVFoundation
import CoreGraphics
import ImageIO
import CoreVideo

func movie(_ name:String,_ c:[String:Int]) throws {
 let w=c["width"]!,h=c["height"]!,fps=Int32(c["fps"]!),count=c["frames"]!,cols=c["columns"]!
 let source=CGImageSourceCreateWithURL(URL(fileURLWithPath:name+"-序列帧.png") as CFURL,nil)!
 let image=CGImageSourceCreateImageAtIndex(source,0,nil)!
 let tmp=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString+".mp4")
 defer {try? FileManager.default.removeItem(at:tmp)}
 let writer=try AVAssetWriter(outputURL:tmp,fileType:.mp4)
 let input=AVAssetWriterInput(mediaType:.video,outputSettings:[AVVideoCodecKey:AVVideoCodecType.h264,AVVideoWidthKey:w,AVVideoHeightKey:h,AVVideoCompressionPropertiesKey:[AVVideoAverageBitRateKey:3800000,AVVideoMaxKeyFrameIntervalKey:20]])
 let attr:[String:Any]=[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA,kCVPixelBufferWidthKey as String:w,kCVPixelBufferHeightKey as String:h]
 let adaptor=AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:input,sourcePixelBufferAttributes:attr)
 writer.add(input)
 guard writer.startWriting() else {throw writer.error!}
 writer.startSession(atSourceTime:.zero)
 for i in 0..<count {
  while !input.isReadyForMoreMediaData {
   if let err=writer.error {throw err}
   Thread.sleep(forTimeInterval:0.003)
  }
  let ok=autoreleasepool{ ()->Bool in
   var buf:CVPixelBuffer?
   guard CVPixelBufferPoolCreatePixelBuffer(nil,adaptor.pixelBufferPool!,&buf)==kCVReturnSuccess,let pixel=buf else{return false}
   CVPixelBufferLockBaseAddress(pixel,[])
   let ctx=CGContext(data:CVPixelBufferGetBaseAddress(pixel),width:w,height:h,bitsPerComponent:8,bytesPerRow:CVPixelBufferGetBytesPerRow(pixel),space:CGColorSpaceCreateDeviceRGB(),bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue)!
   let frame=image.cropping(to:CGRect(x:i%cols*w,y:i/cols*h,width:w,height:h))!
   ctx.draw(frame,in:CGRect(x:0,y:0,width:w,height:h))
   CVPixelBufferUnlockBaseAddress(pixel,[])
   return adaptor.append(pixel,withPresentationTime:CMTime(value:Int64(i),timescale:fps))
  }
  if !ok {throw writer.error ?? NSError(domain:"frame",code:i)}
 }
 let end=CMTime(value:Int64(count),timescale:fps)
 input.markAsFinished()
 writer.endSession(atSourceTime:end)
 let done=DispatchSemaphore(value:0)
 writer.finishWriting{done.signal()};done.wait()
 if let err=writer.error{throw err}
 let mix=AVMutableComposition()
 let video=AVURLAsset(url:tmp),sound=AVURLAsset(url:URL(fileURLWithPath:name+".wav"))
 for (source,type) in [(video,AVMediaType.video),(sound,AVMediaType.audio)] {
  let track=mix.addMutableTrack(withMediaType:type,preferredTrackID:kCMPersistentTrackID_Invalid)!
  try track.insertTimeRange(CMTimeRange(start:.zero,duration:end),of:source.tracks(withMediaType:type)[0],at:.zero)
 }
 let output=URL(fileURLWithPath:name+".mp4")
 let file=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString+".mp4")
 let export=AVAssetExportSession(asset:mix,presetName:AVAssetExportPresetHighestQuality)!
 export.outputURL=file;export.outputFileType = .mp4
 export.exportAsynchronously{done.signal()};done.wait()
 if let err=export.error{throw err}
 let verify=AVURLAsset(url:file)
 precondition(verify.tracks(withMediaType:.audio).count==1 && verify.tracks(withMediaType:.video).count==1 && abs(verify.duration.seconds-end.seconds)<0.08)
 try Data(contentsOf:file).write(to:output,options:.atomic)
 try? FileManager.default.removeItem(at:file)
 print(name,verify.duration.seconds)
}
do {
 let specs=try JSONDecoder().decode([String:[String:Int]].self,from:Data(contentsOf:URL(fileURLWithPath:"动画规格.json")))
 for (name,c) in specs {try movie(name,c)}
} catch {print(error as NSError);exit(1)}
