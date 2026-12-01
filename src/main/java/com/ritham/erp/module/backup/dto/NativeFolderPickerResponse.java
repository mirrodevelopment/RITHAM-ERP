package com.ritham.erp.module.backup.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class NativeFolderPickerResponse {
    private boolean supported;
    private boolean picked;
    private boolean cancelled;
    private String selectedPath;
    private String message;
}
