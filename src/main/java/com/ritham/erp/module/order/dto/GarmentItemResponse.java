package com.ritham.erp.module.order.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class GarmentItemResponse {

    private String garmentType;

    private Integer quantity;

    private List<BigDecimal> unitPrices;

    private BigDecimal subtotalAmount;

    private List<DeliveredUnitInfo> deliveredUnits;

    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class DeliveredUnitInfo {
        private Integer unitIndex;
        private String receiverName;
        private LocalDateTime deliveredAt;
    }
}
