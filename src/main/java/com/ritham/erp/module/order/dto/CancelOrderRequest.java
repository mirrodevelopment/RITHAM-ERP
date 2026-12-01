package com.ritham.erp.module.order.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CancelOrderRequest {

    @DecimalMin(value = "0.00", message = "Refund amount cannot be negative")
    private BigDecimal refundAmount;

    private String refundMode;

    @Size(max = 255, message = "Cancellation reason cannot exceed 255 characters")
    private String cancelReason;

    private String cancelledBy;
}
