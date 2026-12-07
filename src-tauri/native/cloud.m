#import <Foundation/Foundation.h>

// Read the system's upload state without initiating another transfer.
int folio_cloud_status(const char *path) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
        NSArray *keys = @[NSURLIsUbiquitousItemKey, NSURLUbiquitousItemIsUploadedKey,
                          NSURLUbiquitousItemIsUploadingKey, NSURLUbiquitousItemUploadingErrorKey];
        NSDictionary *values = [url resourceValuesForKeys:keys error:nil];
        if (![values[NSURLIsUbiquitousItemKey] boolValue]) return 0;
        if ([values[NSURLUbiquitousItemUploadingErrorKey] isKindOfClass:[NSError class]]) return 4;
        if ([values[NSURLUbiquitousItemIsUploadedKey] boolValue]) return 3;
        if ([values[NSURLUbiquitousItemIsUploadingKey] boolValue]) return 2;
        return 1;
    }
}
